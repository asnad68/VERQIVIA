import unittest
from datetime import datetime, timezone
from pathlib import Path

from src.nothing_enrollment import (
    EnrollmentValidationError,
    RegistrationDraft,
    build_organization_controlled_bundle,
)
from src.nothing_protocol import resolve_claim_relationships
from src.nothing_verify import load_json


ROOT = Path(__file__).resolve().parents[1]


class DomainControlBundleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.checked_at = datetime(2026, 11, 28, 17, 0, 0, tzinfo=timezone.utc)
        self.draft = RegistrationDraft.from_mapping(
            {
                "name": "Example Ltd",
                "website": "https://example.com",
                "domains": ["Example.COM"],
            }
        )
        self.challenge_digest = "ab" * 32

    def build_bundle(self):
        return build_organization_controlled_bundle(
            self.draft,
            "NTH-123456",
            authorization_method="google_oidc+dns_txt",
            controlled_domain="EXAMPLE.com.",
            evidence_id="EVD-123456",
            event_id="VER-123456",
            domain_control_challenge_digest=self.challenge_digest,
            now=self.checked_at,
            validity_days=30,
        )

    def test_dns_check_bundle_uses_one_observation_timestamp(self) -> None:
        bundle = self.build_bundle()
        identity = bundle["identities"][0]
        evidence = bundle["evidence"][0]
        event = bundle["verification_events"][0]
        domain_claim = identity["claims"][0]
        checked_at = "2026-11-28T17:00:00Z"

        self.assertEqual(domain_claim["source"]["checked_at"], checked_at)
        self.assertEqual(domain_claim["valid_from"], checked_at)
        self.assertEqual(evidence["collected_at"], checked_at)
        self.assertEqual(evidence["source"]["accessed_at"], checked_at)
        self.assertEqual(event["occurred_at"], checked_at)
        self.assertEqual(evidence["source"]["reference"], "dns-txt:_nothing-challenge.example.com")
        self.assertIn(self.challenge_digest, evidence["notes"])

        resolution = resolve_claim_relationships(
            identity,
            bundle["evidence"],
            bundle["verification_events"],
            load_json(ROOT / "procedures/registry.json"),
        )
        report = resolution["claims"][domain_claim["claim_id"]]
        self.assertEqual(report["current_event_id"], "VER-123456")
        self.assertEqual(report["current_status"], "SOURCE-VERIFIED")
        self.assertEqual(report["status_consistency"], "CONSISTENT")
        self.assertEqual(report["evidence_ids"], ["EVD-123456"])

    def test_controlled_domain_must_be_in_submitted_registration(self) -> None:
        draft = RegistrationDraft.from_mapping(
            {"name": "Example Ltd", "domains": ["not-example.com"]}
        )
        with self.assertRaises(EnrollmentValidationError):
            build_organization_controlled_bundle(
                draft,
                "NTH-123456",
                authorization_method="google_oidc+dns_txt",
                controlled_domain="example.com",
                evidence_id="EVD-123456",
                event_id="VER-123456",
                domain_control_challenge_digest=self.challenge_digest,
                now=self.checked_at,
            )

    def test_challenge_digest_must_be_sha256_hex(self) -> None:
        with self.assertRaises(EnrollmentValidationError):
            build_organization_controlled_bundle(
                self.draft,
                "NTH-123456",
                authorization_method="google_oidc+dns_txt",
                controlled_domain="example.com",
                evidence_id="EVD-123456",
                event_id="VER-123456",
                domain_control_challenge_digest="not-a-digest",
                now=self.checked_at,
            )


if __name__ == "__main__":
    unittest.main()
