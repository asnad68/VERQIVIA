"""Additional negative tests for the experimental ML-DSA-65 profile.

These are project regression tests only; they are not NIST ACVP known-answer
vectors or an independent cryptographic validation.
"""
import copy
import json
import unittest
from pathlib import Path

from src.nothing_pqc import (
    PQC_PROFILE_VERSION,
    PQC_PROOF_TYPE,
    ProofError,
    create_mldsa65_envelope,
    generate_mldsa65_keypair,
    verify_mldsa65_envelope,
)

ROOT = Path(__file__).resolve().parents[1]
CREATED_AT = "2026-12-04T00:00:00Z"
OBSERVED_AT = "2026-12-04T00:01:00Z"


class ExperimentalMLDSA65NegativeMatrixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.resource = json.loads(
            (ROOT / "examples/NTH-000001.json").read_text(encoding="utf-8")
        )
        cls.private_seed, cls.public_key = generate_mldsa65_keypair()
        cls.other_private_seed, cls.other_public_key = generate_mldsa65_keypair()
        cls.registry = {
            "registry_id": "VERQIVIA-PQC-ISSUER-REGISTRY",
            "version": PQC_PROFILE_VERSION,
            "issuers": [{
                "issuer_id": "VERQIVIA-PQC-TEST-ISSUER",
                "status": "DEMO",
                "keys": [{
                    "key_id": "test-mldsa65-key",
                    "type": PQC_PROOF_TYPE,
                    "public_key": cls.public_key,
                    "status": "ACTIVE",
                    "valid_from": "2026-12-01T00:00:00Z",
                }],
            }],
        }
        cls.envelope = create_mldsa65_envelope(
            cls.resource,
            envelope_id="PQC-000101",
            resource_type="identity",
            resource_id="NTH-000001",
            issuer_id="VERQIVIA-PQC-TEST-ISSUER",
            key_id="test-mldsa65-key",
            private_seed_b64url=cls.private_seed,
            created_at=CREATED_AT,
        )

    def verify(self, envelope=None, resource=None, registry=None, at_time=OBSERVED_AT):
        return verify_mldsa65_envelope(
            self.envelope if envelope is None else envelope,
            self.resource if resource is None else resource,
            self.registry if registry is None else registry,
            at_time=at_time,
        )

    def test_changed_signed_metadata_is_rejected_by_signature(self):
        envelope = copy.deepcopy(self.envelope)
        envelope["envelope_id"] = "PQC-000102"
        result = self.verify(envelope=envelope)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["signature"])

    def test_different_well_formed_public_key_does_not_verify(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["public_key"] = self.other_public_key
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertTrue(result["checks"]["issuer_key"])
        self.assertFalse(result["checks"]["signature"])

    def test_malformed_public_key_length_fails_closed(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["public_key"] = "AAAA"
        with self.assertRaises(ProofError):
            self.verify(registry=registry)

    def test_wrong_registry_parameter_set_fails_without_fallback(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"][0]["type"] = "ML-DSA-87"
        result = self.verify(registry=registry)
        self.assertFalse(result["valid"])
        self.assertFalse(result["checks"]["issuer_key"])

    def test_duplicate_issuer_ids_are_rejected(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"].append(copy.deepcopy(registry["issuers"][0]))
        with self.assertRaises(ProofError):
            self.verify(registry=registry)

    def test_duplicate_key_ids_within_issuer_are_rejected(self):
        registry = copy.deepcopy(self.registry)
        registry["issuers"][0]["keys"].append(
            copy.deepcopy(registry["issuers"][0]["keys"][0])
        )
        with self.assertRaises(ProofError):
            self.verify(registry=registry)

    def test_future_created_proof_fails_at_observation_time(self):
        envelope = create_mldsa65_envelope(
            self.resource,
            envelope_id="PQC-000103",
            resource_type="identity",
            resource_id="NTH-000001",
            issuer_id="VERQIVIA-PQC-TEST-ISSUER",
            key_id="test-mldsa65-key",
            private_seed_b64url=self.private_seed,
            created_at="2026-12-04T00:02:00Z",
        )
        result = self.verify(envelope=envelope)
        self.assertFalse(result["valid"])
        self.assertIn("created after", result["reason"])

    def test_noncanonical_signature_encoding_is_rejected(self):
        envelope = copy.deepcopy(self.envelope)
        envelope["proof"]["signature"] = envelope["proof"]["signature"] + "="
        with self.assertRaises(ProofError):
            self.verify(envelope=envelope)


if __name__ == "__main__":
    unittest.main()
