import json
import unittest
from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from src.nothing_enrollment import (
    EnrollmentValidationError,
    RegistrationDraft,
    allocate_nothing_id,
    build_self_claimed_identity,
    build_organization_controlled_bundle,
)

class EnrollmentTests(unittest.TestCase):
    def test_canonical_digest_is_stable(self):
        a = RegistrationDraft.from_mapping({"name":"Example","domains":["example.com","shop.example.com"]})
        b = RegistrationDraft.from_mapping({"name":"Example","domains":["example.com","shop.example.com"]})
        self.assertEqual(a.digest(), b.digest())

    def test_id_allocator_is_unique_against_existing(self):
        draft = RegistrationDraft.from_mapping({"name":"Example"})
        digest = draft.digest()
        first = allocate_nothing_id(digest)
        second = allocate_nothing_id(digest, {first})
        self.assertNotEqual(first, second)
        self.assertRegex(second, r"^NTH-[0-9]{6}$")

    def test_domains_and_channels_must_be_arrays_of_strings(self):
        with self.assertRaises(EnrollmentValidationError):
            RegistrationDraft.from_mapping({
                "name": "Example",
                "domains": "example.com",
            })
        with self.assertRaises(EnrollmentValidationError):
            RegistrationDraft.from_mapping({
                "name": "Example",
                "channels": ["https://example.com", 123],
            })

    def test_registration_is_self_claimed_not_verified(self):
        draft = RegistrationDraft.from_mapping({
            "name":"Example Company",
            "website":"https://example.com",
            "domains":["example.com"],
            "channels":["https://www.linkedin.com/company/example"],
        })
        identity = build_self_claimed_identity(draft, "NTH-000101")
        self.assertEqual(identity["nothing_id"], "NTH-000101")
        self.assertTrue(identity["claims"])
        self.assertTrue(all(c["status"] == "SELF-CLAIMED" for c in identity["claims"]))
        self.assertFalse(any(c["status"] == "VERIFIED" for c in identity["claims"]))

    def test_organization_controlled_bundle_records_domain_evidence_and_event(self):
        from src.nothing_protocol import resolve_claim_relationships
        from src.nothing_verify import evaluate_claim_validity

        draft = RegistrationDraft.from_mapping({
            "name": "Example Supplier",
            "website": "https://example.com",
            "domains": ["example.com"],
        })
        checked_at = datetime(2026, 11, 28, 12, 0, 0, tzinfo=timezone.utc)
        bundle = build_organization_controlled_bundle(
            draft,
            "NTH-000123",
            authorization_method="google_oidc+dns_txt",
            controlled_domain="example.com",
            evidence_id="EVD-000123",
            event_id="VER-000123",
            domain_control_challenge_digest="cd" * 32,
            now=checked_at,
            validity_days=30,
        )
        identity = bundle["identities"][0]
        evidence = bundle["evidence"][0]
        event = bundle["verification_events"][0]
        self.assertEqual(evidence["type"], "domain_control")
        self.assertEqual(event["evidence"], ["EVD-000123"])
        self.assertEqual(event["claim_id"], identity["claims"][0]["claim_id"])
        self.assertEqual(event["result"]["status"], "SOURCE-VERIFIED")
        self.assertEqual(identity["claims"][0]["valid_until"], "2026-12-28T12:00:00Z")

        registry = json.loads(
            (Path(__file__).resolve().parents[1] / "procedures/registry.json")
            .read_text(encoding="utf-8")
        )
        report = resolve_claim_relationships(
            identity,
            bundle["evidence"],
            bundle["verification_events"],
            registry,
        )
        claim_report = report["claims"][identity["claims"][0]["claim_id"]]
        self.assertEqual(claim_report["current_event_id"], "VER-000123")
        self.assertEqual(claim_report["current_status"], "SOURCE-VERIFIED")
        self.assertEqual(claim_report["status_consistency"], "CONSISTENT")
        self.assertEqual(
            evaluate_claim_validity(
                identity["claims"][0],
                as_of=checked_at + timedelta(days=31),
            )["state"],
            "EXPIRED",
        )

    def test_domain_control_procedure_is_in_deployment_seed_registry(self):
        from src.nothing_protocol import validate_procedure_registry

        root = Path(__file__).resolve().parents[1]
        registry = json.loads((root / "procedures/registry.json").read_text(encoding="utf-8"))
        bundle = json.loads((root / "site/data/demo-bundle.json").read_text(encoding="utf-8"))
        validate_procedure_registry(registry)
        validate_procedure_registry(bundle["procedure_registry"])
        self.assertIn(
            ("NOTHING-DOMAIN-CONTROL-CHECK", "0.1"),
            {(item["id"], item["version"]) for item in registry["procedures"]},
        )
        self.assertIn(
            ("NOTHING-DOMAIN-CONTROL-CHECK", "0.1"),
            {
                (item["id"], item["version"])
                for item in bundle["procedure_registry"]["procedures"]
            },
        )

    def test_rejects_bad_website(self):
        with self.assertRaises(EnrollmentValidationError):
            RegistrationDraft.from_mapping({"name":"Example", "website":"not-a-url"})

if __name__ == "__main__":
    unittest.main()
