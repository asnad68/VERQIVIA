import json
import os
import unittest
from unittest.mock import patch

from src.nothing_company_review import (
    CompanyReviewError,
    email_status,
    send_company_review_invitation,
    send_test_email,
    _email,
)


class _FakeResponse:
    status = 200

    def __init__(self, value=None):
        self.body = json.dumps(value or {"id": "test-provider-message-id"}).encode()

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self, _limit=-1):
        return self.body


class CompanyReviewEmailTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {
            "NOTHING_COMPANY_REVIEW_ADMIN_TOKEN": "a" * 48,
            "RESEND_API_KEY": "re_test_private_key_for_unit_tests",
            "NOTHING_EMAIL_FROM": "VERQIVIA <onboarding@resend.dev>",
            "NOTHING_EMAIL_TEST_RECIPIENT": "owner@example.com",
        }, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_admin_token_is_required_and_compared(self):
        with self.assertRaises(CompanyReviewError) as missing:
            email_status(None)
        self.assertEqual(missing.exception.code, "ADMIN_AUTH_FAILED")
        with self.assertRaises(CompanyReviewError) as wrong:
            email_status("Bearer " + "b" * 48)
        self.assertEqual(wrong.exception.code, "ADMIN_AUTH_FAILED")

    def test_email_status_exposes_no_secret_values(self):
        data = email_status("Bearer " + "a" * 48)
        serialized = json.dumps(data)
        self.assertTrue(data["configured"])
        self.assertEqual(data["provider"], "resend")
        self.assertNotIn("re_test_private_key_for_unit_tests", serialized)
        self.assertNotIn("a" * 48, serialized)

    @patch("src.nothing_company_review.urllib.request.urlopen")
    def test_test_email_calls_provider_and_reports_provider_acceptance(self, urlopen):
        urlopen.return_value = _FakeResponse({"id": "resend-test-123"})
        result = send_test_email("Bearer " + "a" * 48)
        self.assertEqual(result["status"], "accepted_by_provider")
        self.assertEqual(result["message_id"], "resend-test-123")
        self.assertEqual(result["recipient"], "owner@example.com")
        request = urlopen.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.resend.com/emails")
        self.assertEqual(request.method, "POST")
        body = json.loads(request.data.decode())
        self.assertEqual(body["to"], ["owner@example.com"])
        self.assertIn("does not change any verification status", body["text"])

    def test_provider_error_body_is_not_exposed(self):
        import urllib.error
        error = urllib.error.HTTPError(
            "https://api.resend.com/emails", 422, "rejected",
            {"Content-Type": "application/json"}, None,
        )
        with patch("src.nothing_company_review.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(CompanyReviewError) as caught:
                send_test_email("Bearer " + "a" * 48)
        self.assertEqual(caught.exception.code, "EMAIL_PROVIDER_REJECTED")
        self.assertNotIn("api.resend.com", caught.exception.detail)

    def test_test_email_requires_a_controlled_test_recipient(self):
        with patch.dict(os.environ, {"NOTHING_EMAIL_TEST_RECIPIENT": ""}):
            with self.assertRaises(CompanyReviewError) as caught:
                send_test_email("Bearer " + "a" * 48)
        self.assertEqual(caught.exception.code, "INVALID_REQUEST")

    def test_email_address_must_match_exact_organization_domain(self):
        with self.assertRaises(CompanyReviewError) as caught:
            _email("attacker@another.example", "spacex.com")
        self.assertEqual(caught.exception.code, "EMAIL_DOMAIN_MISMATCH")

    def test_company_invitation_is_disabled_by_default(self):
        payload = {
            "organization": "Space Exploration Technologies Corp.",
            "organization_domain": "spacex.com",
            "recipient_email": "corporatesecretary@spacex.com",
            "record_id": "NTH-000002",
            "record_url": "https://asnad68.github.io/VERQIVIA/verify.html?id=SpaceX",
            "claims": [{
                "claim_id": "CLM-000002",
                "statement": "A test statement.",
                "source_urls": ["https://www.sec.gov/"],
            }],
        }
        with self.assertRaises(CompanyReviewError) as caught:
            send_company_review_invitation("Bearer " + "a" * 48, payload)
        self.assertEqual(caught.exception.code, "COMPANY_REVIEW_DISABLED")

    def test_live_invitation_rejects_sender_domain_mismatch_before_database_access(self):
        with patch.dict(os.environ, {
            "NOTHING_COMPANY_REVIEW_ENABLED": "true",
            "NOTHING_COMPANY_REVIEW_SENDER_DOMAIN": "verqivia.example",
            "NOTHING_EMAIL_FROM": "VERQIVIA <send@other.example>",
            "NOTHING_PUBLIC_SITE_ORIGIN": "https://asnad68.github.io/VERQIVIA",
        }):
            with self.assertRaises(CompanyReviewError) as caught:
                send_company_review_invitation("Bearer " + "a" * 48, {})
        self.assertEqual(caught.exception.code, "SENDER_DOMAIN_NOT_CONFIGURED")


if __name__ == "__main__":
    unittest.main()
