import json
import unittest
from pathlib import Path
from datetime import datetime, timezone

from jsonschema import Draft202012Validator, FormatChecker

from src.verqivia_profile import (
    PROFILE_TYPE,
    PROFILE_VERSION,
    build_portable_profile,
)


ROOT = Path(__file__).resolve().parents[1]


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


class PortableProfileTests(unittest.TestCase):
    def setUp(self):
        self.identity = read_json(ROOT / "examples/NTH-000001.json")
        self.evidence = [read_json(ROOT / "examples/EVD-000001.json")]
        self.events = [read_json(ROOT / "examples/VER-000001.json")]
        self.registry = read_json(ROOT / "procedures/registry.json")
        self.schema = read_json(ROOT / "schema/portable-verification-profile.schema.json")

    def test_profile_is_schema_valid(self):
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=self.registry,
            public_verify_url="https://example.test/verify.html?id=NTH-000001",
        )
        errors = list(
            Draft202012Validator(
                self.schema, format_checker=FormatChecker()
            ).iter_errors(profile)
        )
        self.assertEqual(errors, [])

    def test_profile_is_additive_and_non_destructive(self):
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=self.registry,
        )
        self.assertEqual(profile["profile_type"], PROFILE_TYPE)
        self.assertEqual(profile["profile_version"], PROFILE_VERSION)
        self.assertEqual(profile["verqivia_id"], self.identity["nothing_id"])
        self.assertNotIn("proofs", profile)
        self.assertEqual(
            profile["claims"][0]["evidence_provenance"]["status"],
            "PROVENANCE_COMPLETE",
        )

    def test_profile_can_include_cryptographic_proof_references(self):
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=self.registry,
            cryptographic_proofs=[
                {
                    "envelope_id": "CRD-000002",
                    "resource_hash": "4748a2e75473d64c6b56ee195f12e64cc558c31bf8d7ea40a99337d8bd2b1700",
                    "verification": {"valid": True, "state": "VALID"},
                    "url": "/v1/proofs/CRD-000002",
                }
            ],
        )
        self.assertEqual(profile["proofs"][0]["envelope_id"], "CRD-000002")
        self.assertTrue(profile["proofs"][0]["verification"]["valid"])
        self.assertEqual(profile["proofs"][0]["verification"]["state"], "VALID")

    def test_claims_follow_resolved_status(self):
        identity = json.loads(json.dumps(self.identity))
        identity["claims"][0]["status"] = "SELF-CLAIMED"
        profile = build_portable_profile(
            identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=self.registry,
        )
        self.assertEqual(profile["claims"][0]["status"], "SOURCE-VERIFIED")
        self.assertEqual(profile["claims"][0]["current_event_id"], "VER-000001")
        self.assertEqual(profile["claims"][0]["scope"], self.events[0]["result"]["scope"])

    def test_revoked_identity_maps_to_revoked_profile(self):
        identity = json.loads(json.dumps(self.identity))
        identity["revocation"] = {
            "status": "REVOKED",
            "reason": "Synthetic test only",
            "revoked_at": "2026-09-25T00:00:00Z",
        }
        profile = build_portable_profile(identity)
        self.assertEqual(profile["status"], "REVOKED")

    def test_missing_source_attribution_is_reported_without_changing_claim_status(self):
        evidence = json.loads(json.dumps(self.evidence))
        evidence[0]["source"].pop("publisher")
        evidence[0]["source"].pop("accessed_at")
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=evidence,
            procedure_registry=self.registry,
        )
        claim = profile["claims"][0]
        self.assertEqual(claim["status"], "SOURCE-VERIFIED")
        self.assertEqual(claim["evidence_provenance"]["status"], "PROVENANCE_PARTIAL")
        self.assertEqual(
            claim["evidence_provenance"]["missing"][0]["fields"],
            ["source.publisher", "source.accessed_at"],
        )
        self.assertIn("does not authenticate", claim["evidence_provenance"]["interpretation"])

    def test_claim_without_evidence_is_explicitly_reported(self):
        profile = build_portable_profile(self.identity)
        claim = profile["claims"][0]
        self.assertEqual(claim["evidence_provenance"]["status"], "NO_EVIDENCE")
        self.assertEqual(claim["evidence_provenance"]["evidence_count"], 0)

    def test_partial_verification_inputs_are_rejected(self):
        with self.assertRaises(ValueError):
            build_portable_profile(
                self.identity,
                verification_events=self.events,
                evidence_records=self.evidence,
            )


    def test_source_age_is_unassessed_when_procedure_has_no_explicit_policy(self):
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=self.registry,
            as_of=datetime(2026, 9, 26, tzinfo=timezone.utc),
        )
        freshness = profile["claims"][0]["evidence_freshness"]
        self.assertEqual(freshness["state"], "UNASSESSED")
        self.assertEqual(freshness["details"][0]["state"], "POLICY_NOT_CONFIGURED")
        self.assertEqual(freshness["details"][0]["age_seconds"], 86400)
        self.assertEqual(profile["claims"][0]["status"], "SOURCE-VERIFIED")

    def test_explicit_procedure_policy_marks_old_source_stale_without_rejecting_claim(self):
        registry = json.loads(json.dumps(self.registry))
        registry["procedures"][0]["evidence_freshness"] = {
            "web_page": {"max_age_seconds": 3600}
        }
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=registry,
            as_of=datetime(2026, 9, 26, tzinfo=timezone.utc),
        )
        claim = profile["claims"][0]
        self.assertEqual(claim["evidence_freshness"]["state"], "STALE")
        self.assertEqual(claim["evidence_freshness"]["details"][0]["max_age_seconds"], 3600)
        self.assertEqual(claim["status"], "SOURCE-VERIFIED")

    def test_explicit_procedure_policy_marks_recent_source_fresh(self):
        registry = json.loads(json.dumps(self.registry))
        registry["procedures"][0]["evidence_freshness"] = {
            "web_page": {"max_age_seconds": 172800}
        }
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=self.evidence,
            procedure_registry=registry,
            as_of=datetime(2026, 9, 26, tzinfo=timezone.utc),
        )
        self.assertEqual(profile["claims"][0]["evidence_freshness"]["state"], "FRESH")

    def test_policy_requires_access_timestamp_and_flags_future_time(self):
        registry = json.loads(json.dumps(self.registry))
        registry["procedures"][0]["evidence_freshness"] = {
            "web_page": {"max_age_seconds": 172800}
        }
        evidence = json.loads(json.dumps(self.evidence))
        evidence[0]["source"].pop("accessed_at")
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=evidence,
            procedure_registry=registry,
            as_of=datetime(2026, 9, 26, tzinfo=timezone.utc),
        )
        self.assertEqual(
            profile["claims"][0]["evidence_freshness"]["state"],
            "UNKNOWN_TIMESTAMP",
        )

        future = json.loads(json.dumps(self.evidence))
        future[0]["source"]["accessed_at"] = "2026-09-27T00:00:00Z"
        profile = build_portable_profile(
            self.identity,
            verification_events=self.events,
            evidence_records=future,
            procedure_registry=registry,
            as_of=datetime(2026, 9, 26, tzinfo=timezone.utc),
        )
        self.assertEqual(
            profile["claims"][0]["evidence_freshness"]["state"],
            "FUTURE_TIMESTAMP",
        )

    def test_invalid_freshness_policy_is_rejected(self):
        registry = json.loads(json.dumps(self.registry))
        registry["procedures"][0]["evidence_freshness"] = {
            "web_page": {"max_age_seconds": True}
        }
        with self.assertRaises(ValueError):
            build_portable_profile(
                self.identity,
                verification_events=self.events,
                evidence_records=self.evidence,
                procedure_registry=registry,
            )


if __name__ == "__main__":
    unittest.main()
