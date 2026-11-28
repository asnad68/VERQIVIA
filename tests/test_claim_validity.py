import json
import unittest
from datetime import datetime, timezone
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

from src.nothing_api import _identity_view
from src.nothing_verify import ValidationError, evaluate_claim_validity, validate_identity
from src.verqivia_profile import build_portable_profile

ROOT = Path(__file__).resolve().parents[1]


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


class ClaimValidityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.as_of = datetime(2026, 11, 28, 12, 0, 0, tzinfo=timezone.utc)

    def test_claim_without_expiry_is_explicitly_not_time_bounded(self) -> None:
        self.assertEqual(
            evaluate_claim_validity({"claim_id": "CLM-000001"}, as_of=self.as_of),
            {"state": "NOT_TIME_BOUNDED"},
        )

    def test_future_valid_from_is_not_yet_valid(self) -> None:
        result = evaluate_claim_validity(
            {"valid_from": "2026-11-28T12:00:01Z", "valid_until": "2026-12-01T00:00:00Z"},
            as_of=self.as_of,
        )
        self.assertEqual(result["state"], "NOT_YET_VALID")
        self.assertEqual(result["evaluated_at"], "2026-11-28T12:00:00Z")

    def test_expiry_window_is_current_before_exclusive_end(self) -> None:
        result = evaluate_claim_validity(
            {"valid_from": "2026-11-28T11:00:00Z", "valid_until": "2026-11-28T12:00:01Z"},
            as_of=self.as_of,
        )
        self.assertEqual(result["state"], "CURRENT")

    def test_valid_until_is_exclusive_and_expired_at_boundary(self) -> None:
        result = evaluate_claim_validity(
            {"valid_from": "2026-11-01T00:00:00Z", "valid_until": "2026-11-28T12:00:00Z"},
            as_of=self.as_of,
        )
        self.assertEqual(result["state"], "EXPIRED")

    def test_timezones_are_compared_as_instants(self) -> None:
        result = evaluate_claim_validity(
            {"valid_from": "2026-11-28T15:00:00+03:00", "valid_until": "2026-11-29T15:00:00+03:00"},
            as_of=self.as_of,
        )
        self.assertEqual(result["state"], "CURRENT")

    def test_inverted_validity_interval_is_rejected(self) -> None:
        identity = {
            "nothing_id": "NTH-123456",
            "version": "0.1",
            "subject": {"name": "Example Supplier", "type": "business"},
            "claims": [{
                "claim_id": "CLM-123456",
                "statement": "Domain control",
                "status": "SOURCE-VERIFIED",
                "valid_from": "2026-12-01T00:00:00Z",
                "valid_until": "2026-11-01T00:00:00Z",
            }],
        }
        with self.assertRaises(ValidationError):
            validate_identity(identity)

    def test_identity_api_view_exposes_expired_validity_without_rewriting_status(self) -> None:
        identity = {
            "nothing_id": "NTH-123456",
            "version": "0.1",
            "subject": {"name": "Example Supplier", "type": "business"},
            "claims": [{
                "claim_id": "CLM-123456",
                "statement": "Control of supplier.example",
                "status": "SOURCE-VERIFIED",
                "valid_until": "2026-01-01T00:00:00Z",
            }],
        }
        resolution = {
            "claims": {
                "CLM-123456": {
                    "current_event_id": None,
                    "current_status": None,
                    "evidence_ids": [],
                }
            }
        }
        view = _identity_view(identity, [], resolution)
        self.assertEqual(view["claims"][0]["recorded_status"], "SOURCE-VERIFIED")
        self.assertEqual(view["claims"][0]["validity"]["state"], "EXPIRED")
        self.assertIn("evaluated_at", view["claims"][0]["validity"])

    def test_portable_profile_flags_expired_domain_and_relationship(self) -> None:
        identity = read_json(ROOT / "examples/NTH-000001.json")
        profile = build_portable_profile(
            identity,
            domains=[{
                "domain": "supplier.example",
                "status": "SOURCE-VERIFIED",
                "valid_until": "2026-01-01T00:00:00Z",
            }],
            relationships=[{
                "relationship_id": "REL-000001",
                "relationship_type": "official_domain",
                "target": "supplier.example",
                "status": "SOURCE-VERIFIED",
                "valid_until": "2026-01-01T00:00:00Z",
            }],
            as_of=self.as_of,
        )
        self.assertEqual(profile["domains"][0]["validity"]["state"], "EXPIRED")
        self.assertEqual(profile["relationships"][0]["validity"]["state"], "EXPIRED")
        self.assertEqual(profile["claims"][0]["validity"]["state"], "NOT_TIME_BOUNDED")
        schema = read_json(ROOT / "schema/portable-verification-profile.schema.json")
        errors = list(
            Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(profile)
        )
        self.assertEqual(errors, [])

    def test_expired_claim_window_is_included_in_portable_profile(self) -> None:
        identity = read_json(ROOT / "examples/NTH-000001.json")
        identity["claims"][0]["valid_until"] = "2026-01-01T00:00:00Z"
        profile = build_portable_profile(identity, as_of=self.as_of)
        self.assertEqual(profile["claims"][0]["validity"]["state"], "EXPIRED")
        self.assertEqual(profile["claims"][0]["valid_until"], "2026-01-01T00:00:00Z")


if __name__ == "__main__":
    unittest.main()
