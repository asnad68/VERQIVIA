import copy
import json
import unittest
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from src.nothing_pqc import (
    MLDSA65_PUBLIC_KEY_BYTES,
    MLDSA65_SIGNATURE_BYTES,
    PQC_CONTEXT_TEXT,
    PQC_PROFILE,
    PQC_PROFILE_VERSION,
    PQC_PROOF_TYPE,
    ProofError,
    create_mldsa65_envelope,
    generate_mldsa65_keypair,
    validate_mldsa65_envelope,
    verify_mldsa65_envelope,
)

ROOT = Path(__file__).resolve().parents[1]
CREATED_AT = "2026-12-04T00:00:00Z"
OBSERVED_AT = "2026-12-04T00:01:00Z"


class ExperimentalMLDSA65ProofTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.identity = json.loads(
            (ROOT / "examples/NTH-000001.json").read_text(encoding="utf-8")
        )
        cls.private_seed, cls.public_key = generate_mldsa65_keypair()
        cls.registry = {
            "registry_id": "VERQIVIA-PQC-ISSUER-REGISTRY",
            "version": PQC_PROFILE_VERSION,
            "issuers": [
                {
                    "issuer_id": "VERQIVIA-PQC-TEST-ISSUER",
                    "status": "DEMO",
                    "keys": [
                        {
                            "key_id": "test-mldsa65-key",
                            "type": PQC_PROOF_TYPE,
                            "public_key": cls.public_key,
                            "status": "ACTIVE",
                            "valid_from": "2026-12-01T00:00:00Z",
                        }
                    ],
                }
            ],
        }
        cls.envelope = create_mldsa65_envelope(
            cls.identity,
            envelope_id="PQC-000001",
            resource_type="identity",
            resource_id="NTH-000001",
            issuer_id="VERQIVIA-PQC-TEST-ISSUER",
            key_id="test-mldsa65-key",
            private_seed_b64url=cls.private_seed,
            created_at=CREATED_AT,
        )

    def setUp(self):
        self.identity = copy.deepcopy(self.identity)
        self.registry = copy.deepcopy(self.registry)
        self.envelope = copy.deepcopy(self.envelope)

    def verify(self, envelope=None, resource=None, registry=None, at_time=OBSERVED_AT):
        return verify_mldsa65_envelope(
            self.envelope if envelope is None else envelope,
            self.identity if resource is None else resource,
            self.registry if registry is None else registry,
            at_time=at_time,
        )

    def test_ephemeral_ml_dsa_65_proof_verifies(self):
        result = self.verify()
        self.assertTrue(result["valid"])
        self.assertEqual(result["profile"], PQC_PROFILE)
        self.assertEqual(result["algorithm"], "ML-DSA-65")
        self.assertTrue(all(result["checks"].values()))
        self.assertEqual(len(self.envelope["proof"]["signature"]), 4412)

    def test_generated_key_and_signature_sizes_match_fips_profile(self):
        from src.nothing_pqc import _decode_b64url

        public_bytes = _decode_b64url(
            self.public_key, "test public key", MLDSA65_PUBLIC_KEY_BYTES
        )
        signature = _decode_b64url(
            self.envelope["proof"]["signature"], "test signature", MLDSA65_SIGNATURE_BYTES
        )
        self.assertEqual(len(public_bytes), 1952)
        self.assertEqual(len(signature), 3309)

    def test_tampered_resource_fails_hash_check(self):
        altered = copy.deepcopy(self.identity)
        altered["claims"][0]["statement"] = "altered after signing"
        result = self.verify(resource=altered)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["resource_hash"])

    def test_tampered_signature_fails_verification(self):
        altered = copy.deepcopy(self.envelope)
        signature = altered["proof"]["signature"]
        altered["proof"]["signature"] = ("A" if signature[0] != "A" else "B") + signature[1:]
        result = self.verify(envelope=altered)
        self.assertFalse(result["valid"])
        self.assertTrue(result["checks"]["resource_hash"])
        self.assertTrue(result["checks"]["issuer_key"])
        self.assertFalse(result["checks"]["signature"])

    def test_unknown_issuer_fails_closed(self):
        altered = copy.deepcopy(self.envelope)
        altered["issuer"]["issuer_id"] = "UNKNOWN-PQC-ISSUER"
        result = self.verify(envelope=altered)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_unknown_key_fails_closed(self):
        altered = copy.deepcopy(self.envelope)
        altered["issuer"]["key_id"] = "unknown-key"
        result = self.verify(envelope=altered)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_retired_key_fails_closed(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["status"] = "RETIRED"
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_revoked_key_fails_closed(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["status"] = "REVOKED"
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_wrong_registry_algorithm_fails_without_fallback(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["type"] = "Ed25519"
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_classical_algorithm_downgrade_is_rejected(self):
        altered = copy.deepcopy(self.envelope)
        altered["proof"]["type"] = "NOTHING-ED25519"
        with self.assertRaises(ProofError):
            self.verify(envelope=altered)

    def test_non_string_resource_type_fails_closed(self):
        altered = copy.deepcopy(self.envelope)
        altered["resource_type"] = ["identity"]
        with self.assertRaises(ProofError):
            validate_mldsa65_envelope(altered)

    def test_non_string_registry_status_fails_closed(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["status"] = ["DEMO"]
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_unknown_profile_version_is_rejected(self):
        altered = copy.deepcopy(self.envelope)
        altered["version"] = "0.1"
        with self.assertRaises(ProofError):
            validate_mldsa65_envelope(altered)

    def test_wrong_context_is_rejected(self):
        altered = copy.deepcopy(self.envelope)
        altered["proof"]["context"] = "wrong-context"
        with self.assertRaises(ProofError):
            validate_mldsa65_envelope(altered)

    def test_resource_identifier_must_match_resource(self):
        with self.assertRaises(ProofError):
            create_mldsa65_envelope(
                self.identity,
                envelope_id="PQC-000002",
                resource_type="identity",
                resource_id="NTH-000002",
                issuer_id="VERQIVIA-PQC-TEST-ISSUER",
                key_id="test-mldsa65-key",
                private_seed_b64url=self.private_seed,
                created_at=CREATED_AT,
            )

    def test_key_not_yet_valid_at_proof_creation_fails(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["valid_from"] = "2026-12-04T00:00:01Z"
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertIn("before the PQC key became valid", result["reason"])

    def test_expired_key_at_observation_time_fails(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["valid_until"] = "2026-12-04T00:01:00Z"
        result = self.verify(registry=registry, at_time=OBSERVED_AT)
        self.assertFalse(result["valid"])
        self.assertIn("expired at the requested verification time", result["reason"])

    def test_future_created_proof_fails_when_observation_time_is_omitted(self):
        future_envelope = create_mldsa65_envelope(
            self.identity,
            envelope_id="PQC-000004",
            resource_type="identity",
            resource_id="NTH-000001",
            issuer_id="VERQIVIA-PQC-TEST-ISSUER",
            key_id="test-mldsa65-key",
            private_seed_b64url=self.private_seed,
            created_at="2099-12-04T00:00:00Z",
        )
        result = verify_mldsa65_envelope(
            future_envelope,
            self.identity,
            self.registry,
        )
        self.assertFalse(result["valid"])
        self.assertIn("created after", result["reason"])

    def test_empty_or_reversed_key_window_is_rejected(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["valid_from"] = "2026-12-04T00:02:00Z"
        registry["issuers"][0]["keys"][0]["valid_until"] = "2026-12-04T00:02:00Z"
        with self.assertRaises(ProofError):
            self.verify(registry=registry)

    def test_short_signature_is_rejected_structurally(self):
        altered = copy.deepcopy(self.envelope)
        altered["proof"]["signature"] = "AAAA"
        with self.assertRaises(ProofError):
            validate_mldsa65_envelope(altered)

    def test_wrong_resource_type_is_rejected(self):
        altered = copy.deepcopy(self.envelope)
        altered["resource_type"] = "evidence"
        with self.assertRaises(ProofError):
            validate_mldsa65_envelope(altered)

    def test_pqc_schemas_are_valid_and_match_generated_test_instances(self):
        envelope_schema = json.loads(
            (ROOT / "schema/pqc-proof-envelope.schema.json").read_text(encoding="utf-8")
        )
        registry_schema = json.loads(
            (ROOT / "schema/pqc-issuer-registry.schema.json").read_text(encoding="utf-8")
        )
        Draft202012Validator.check_schema(envelope_schema)
        Draft202012Validator.check_schema(registry_schema)
        envelope_validator = Draft202012Validator(
            envelope_schema, format_checker=FormatChecker()
        )
        registry_validator = Draft202012Validator(
            registry_schema, format_checker=FormatChecker()
        )
        self.assertEqual(list(envelope_validator.iter_errors(self.envelope)), [])
        self.assertEqual(list(registry_validator.iter_errors(self.registry)), [])
        self.assertEqual(self.envelope["proof"]["context"], PQC_CONTEXT_TEXT)


if __name__ == "__main__":
    unittest.main()
