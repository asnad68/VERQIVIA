import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from src import nothing_enrollment_gateway as gateway
from src.nothing_enrollment import RegistrationDraft
from src.nothing_identity_control import issue_domain_challenge_token


class FakeStore:
    def __init__(self, challenge):
        self.challenge = challenge

    def get_auth_challenge(self, challenge_id):
        if challenge_id != self.challenge["challenge_id"]:
            raise AssertionError("unexpected challenge id")
        return self.challenge


class EnrollmentGatewayTests(unittest.TestCase):
    def test_gateway_imports_and_google_authorization_binding(self):
        draft = RegistrationDraft.from_mapping(
            {
                "name": "Apple",
                "website": "https://www.apple.com",
                "domains": ["apple.com"],
            }
        )
        checked_at = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(seconds=10)
        authorized_at = checked_at + timedelta(seconds=1)
        issued_at = checked_at - timedelta(seconds=5)
        challenge = {
            "challenge_id": "google-1",
            "purpose": "google_oidc",
            "authorization_status": "AUTHORIZED",
            "registration_consumed_at": None,
            "wallet_address": None,
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": "2999-01-01T00:00:00+00:00",
            "authorization": {
                "registration_digest": draft.digest(),
                "domain": "apple.com",
                "authorization_method": "google_oidc+dns_txt",
                "domain_control_checked_at": checked_at.isoformat().replace("+00:00", "Z"),
                "domain_control_challenge_digest": "a" * 64,
                "authorized_at": authorized_at.isoformat().replace("+00:00", "Z"),
            },
        }
        authorization = gateway._registration_authorization(
            FakeStore(challenge),
            "google-1",
            "0x1111111111111111111111111111111111111111",
            draft,
        )
        self.assertEqual(authorization["domain"], "apple.com")

    def test_domain_control_uses_dns_only_after_signed_challenge_validation(self):
        secret = "synthetic-test-secret-" + ("x" * 32)
        now = datetime.now(timezone.utc)
        valid = issue_domain_challenge_token(
            "example.com",
            secret,
            now=now,
            ttl_seconds=300,
        )
        expired = issue_domain_challenge_token(
            "example.com",
            secret,
            now=now - timedelta(seconds=600),
            ttl_seconds=300,
        )

        with patch.object(gateway, "DOMAIN_CHALLENGE_SECRET", secret), \
             patch.object(gateway, "verify_domain_txt", return_value=True) as dns_check:
            self.assertTrue(gateway._verify_domain_control("example.com", valid.challenge))
            dns_check.assert_called_once()
            dns_check.reset_mock()

            self.assertFalse(gateway._verify_domain_control("example.com", expired.challenge))
            dns_check.assert_not_called()

    def test_domain_control_timestamp_is_returned_for_the_dns_observation(self):
        secret = "synthetic-test-secret-" + ("x" * 32)
        challenge = issue_domain_challenge_token(
            "example.com",
            secret,
            ttl_seconds=300,
        )
        with patch.object(gateway, "DOMAIN_CHALLENGE_SECRET", secret), \\
             patch.object(gateway, "verify_domain_challenge_token", return_value=True) as token_check, \\
             patch.object(gateway, "verify_domain_txt", return_value=True):
            checked_at = gateway._verify_domain_control_at("example.com", challenge.challenge)
        self.assertIsInstance(checked_at, datetime)
        self.assertIsNotNone(checked_at.tzinfo)
        self.assertEqual(checked_at.utcoffset(), timedelta(0))
        self.assertEqual(checked_at.microsecond, 0)
        self.assertEqual(token_check.call_count, 2)

    def test_domain_challenge_is_rechecked_after_dns_resolution(self):
        secret = "synthetic-test-secret-" + ("x" * 32)
        challenge = issue_domain_challenge_token(
            "example.com",
            secret,
            ttl_seconds=300,
        )
        with patch.object(gateway, "DOMAIN_CHALLENGE_SECRET", secret), \
             patch.object(gateway, "verify_domain_challenge_token", side_effect=[True, False]) as token_check, \
             patch.object(gateway, "verify_domain_txt", return_value=True) as dns_check:
            self.assertFalse(gateway._verify_domain_control("example.com", challenge.challenge))
        self.assertEqual(token_check.call_count, 2)
        dns_check.assert_called_once()

    def test_domain_control_rejects_challenge_for_another_domain_before_dns(self):
        secret = "synthetic-test-secret-" + ("x" * 32)
        challenge = issue_domain_challenge_token(
            "example.com",
            secret,
            ttl_seconds=300,
        )
        with patch.object(gateway, "DOMAIN_CHALLENGE_SECRET", secret), \
             patch.object(gateway, "verify_domain_txt", return_value=True) as dns_check:
            self.assertFalse(gateway._verify_domain_control("other.example", challenge.challenge))
            dns_check.assert_not_called()

    def test_rate_limiter_bounds_unique_key_memory(self):
        limiter = gateway.RateLimiter(max_keys=2)
        self.assertTrue(limiter.allow("a"))
        self.assertTrue(limiter.allow("b"))
        self.assertFalse(limiter.allow("c"))

    def test_safe_json_rejects_duplicate_keys(self):
        body = b'{"registration":{"name":"Example"},"registration":{"name":"Attacker"}}'
        with self.assertRaises(gateway.EnrollmentValidationError):
            gateway._safe_json(body)

    def test_registration_authorization_rejects_missing_dns_audit_timestamp(self):
        draft = RegistrationDraft.from_mapping({"name": "Example", "domains": ["example.com"]})
        now = datetime.now(timezone.utc).replace(microsecond=0)
        challenge = {
            "challenge_id": "google-missing-audit",
            "purpose": "google_oidc",
            "authorization_status": "AUTHORIZED",
            "registration_consumed_at": None,
            "wallet_address": None,
            "issued_at": (now - timedelta(seconds=30)).isoformat().replace("+00:00", "Z"),
            "expires_at": (now + timedelta(minutes=5)).isoformat().replace("+00:00", "Z"),
            "authorization": {
                "registration_digest": draft.digest(),
                "domain": "example.com",
                "authorized_at": now.isoformat().replace("+00:00", "Z"),
                "domain_control_challenge_digest": "b" * 64,
            },
        }
        with self.assertRaises(gateway.ConflictError):
            gateway._registration_authorization(
                FakeStore(challenge),
                "google-missing-audit",
                "0x1111111111111111111111111111111111111111",
                draft,
            )

    def test_registration_authorization_rejects_already_expired_challenge(self):
        draft = RegistrationDraft.from_mapping({"name": "Example", "domains": ["example.com"]})
        now = datetime.now(timezone.utc).replace(microsecond=0)
        issued_at = now - timedelta(minutes=10)
        checked_at = now - timedelta(minutes=9)
        authorized_at = now - timedelta(minutes=8)
        expires_at = now - timedelta(minutes=7)
        challenge = {
            "challenge_id": "google-expired",
            "purpose": "google_oidc",
            "authorization_status": "AUTHORIZED",
            "registration_consumed_at": None,
            "wallet_address": None,
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": expires_at.isoformat().replace("+00:00", "Z"),
            "authorization": {
                "registration_digest": draft.digest(),
                "domain": "example.com",
                "domain_control_checked_at": checked_at.isoformat().replace("+00:00", "Z"),
                "domain_control_challenge_digest": "c" * 64,
                "authorized_at": authorized_at.isoformat().replace("+00:00", "Z"),
            },
        }
        with self.assertRaises(gateway.ConflictError):
            gateway._registration_authorization(
                FakeStore(challenge),
                "google-expired",
                "0x1111111111111111111111111111111111111111",
                draft,
            )

    def test_google_authorization_rejects_changed_registration(self):
        draft = RegistrationDraft.from_mapping(
            {"name": "Apple", "domains": ["apple.com"]}
        )
        changed = RegistrationDraft.from_mapping(
            {"name": "Apple", "domains": ["example.com"]}
        )
        checked_at = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(seconds=10)
        authorized_at = checked_at + timedelta(seconds=1)
        issued_at = checked_at - timedelta(seconds=5)
        challenge = {
            "challenge_id": "google-2",
            "purpose": "google_oidc",
            "authorization_status": "AUTHORIZED",
            "registration_consumed_at": None,
            "wallet_address": None,
            "issued_at": issued_at.isoformat().replace("+00:00", "Z"),
            "expires_at": "2999-01-01T00:00:00+00:00",
            "authorization": {
                "registration_digest": draft.digest(),
                "domain": "apple.com",
                "authorization_method": "google_oidc+dns_txt",
                "domain_control_checked_at": checked_at.isoformat().replace("+00:00", "Z"),
                "domain_control_challenge_digest": "a" * 64,
                "authorized_at": authorized_at.isoformat().replace("+00:00", "Z"),
            },
        }
        with self.assertRaises(Exception):
            gateway._registration_authorization(
                FakeStore(challenge),
                "google-2",
                "0x1111111111111111111111111111111111111111",
                changed,
            )


if __name__ == "__main__":
    unittest.main()
