import unittest
from datetime import datetime, timezone

from src.nothing_enrollment import EnrollmentValidationError, RegistrationDraft
from src.nothing_identity_control import (
    IdentityControlError,
    build_domain_challenge,
    build_siwe_message,
    domain_from_email,
    domain_from_url,
    evaluate_official_claim,
    normalize_domain,
    verify_google_workspace_principal,
    wallet_principal,
    verify_domain_txt,
)
from src.nothing_enrollment import build_organization_controlled_identity



class IdentityControlTests(unittest.TestCase):
    def test_domain_normalization(self):
        self.assertEqual(normalize_domain("WWW.Example.COM."), "www.example.com")
        self.assertEqual(domain_from_email("Admin@Example.com"), "example.com")
        self.assertEqual(domain_from_url("https://example.com/path"), "example.com")

    def test_private_domain_rejected(self):
        for value in ("localhost", "example.local", "example.internal", "127.0.0.1"):
            with self.assertRaises(IdentityControlError):
                normalize_domain(value)

    def test_google_workspace_requires_verified_org_domain(self):
        principal = verify_google_workspace_principal(
            subject="google-sub-1",
            email="admin@apple.com",
            email_verified=True,
            hosted_domain="apple.com",
            expected_domain="apple.com",
        )
        self.assertEqual(principal.method, "google_workspace")
        self.assertEqual(principal.email_domain, "apple.com")

    def test_personal_google_address_cannot_be_bound_to_org_domain(self):
        with self.assertRaises(IdentityControlError):
            verify_google_workspace_principal(
                subject="google-sub-2",
                email="someone@gmail.com",
                email_verified=True,
                hosted_domain=None,
                expected_domain="apple.com",
            )

    def test_domain_challenge_is_stable_when_supplied(self):
        challenge = build_domain_challenge("apple.com", challenge="fixed-test-token-12345678901234567890")
        self.assertEqual(challenge.record_name, "_nothing-challenge.apple.com")
        self.assertEqual(challenge.record_value, "NOTHING-DOMAIN-VERIFICATION=fixed-test-token-12345678901234567890")
        self.assertEqual(len(challenge.challenge_digest), 64)

    def test_dns_txt_control_check_accepts_exact_challenge_value(self):
        class Answer:
            strings = [b"NOTHING-DOMAIN-VERIFICATION=fixed-challenge-token-12345"]

        class Resolver:
            def __init__(self, answers=None, error=None):
                self.answers = answers or []
                self.error = error
                self.calls = []

            def resolve(self, name, rdtype="TXT", lifetime=5.0):
                self.calls.append((name, rdtype, lifetime))
                if self.error:
                    raise self.error
                return self.answers

        challenge = build_domain_challenge(
            "example.com",
            challenge="fixed-challenge-token-12345",
        )
        resolver = Resolver([Answer()])
        self.assertTrue(verify_domain_txt(challenge, resolver))
        self.assertEqual(
            resolver.calls,
            [("_nothing-challenge.example.com", "TXT", 5.0)],
        )

    def test_dns_txt_control_check_fails_closed_for_missing_or_wrong_record(self):
        class Answer:
            strings = [b"NOTHING-DOMAIN-VERIFICATION=wrong-token"]

        class Resolver:
            def resolve(self, name, rdtype="TXT", lifetime=5.0):
                return [Answer()]

        challenge = build_domain_challenge(
            "example.com",
            challenge="expected-challenge-token",
        )
        self.assertFalse(verify_domain_txt(challenge, Resolver()))

    def test_dns_txt_control_check_fails_closed_on_resolver_error(self):
        class Resolver:
            def resolve(self, name, rdtype="TXT", lifetime=5.0):
                raise TimeoutError("synthetic DNS timeout")

        challenge = build_domain_challenge(
            "example.com",
            challenge="expected-challenge-token",
        )
        self.assertFalse(verify_domain_txt(challenge, Resolver()))

    def test_wallet_is_not_company_ownership_by_itself(self):
        principal = wallet_principal(
            subject="wallet-subject",
            address="0x1111111111111111111111111111111111111111",
        )
        decision = evaluate_official_claim(
            brand_name="Apple",
            requested_domain="apple.com",
            domain_controlled=False,
            principal=principal,
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.state, "AUTHENTICATED_BUT_NOT_ORGANIZATION_CONTROLLED")

    def test_organization_controlled_identity_is_accepted_by_core_validator(self):
        from src.nothing_verify import validate_identity

        draft = RegistrationDraft.from_mapping(
            {
                "name": "Apple",
                "website": "https://www.apple.com",
                "domains": ["apple.com"],
            }
        )
        identity = build_organization_controlled_identity(
            draft,
            "NTH-000123",
            authorization_method="google_oidc+dns_txt",
            controlled_domain="apple.com",
        )
        validate_identity(identity)
        self.assertEqual(identity["claims"][0]["source"]["type"], "domain_control")
        self.assertEqual(identity["claims"][0]["status"], "SOURCE-VERIFIED")
        self.assertEqual(identity["claims"][1]["status"], "SELF-CLAIMED")
        self.assertEqual(identity["claims"][2]["status"], "SELF-CLAIMED")

    def test_organization_control_claim_expires_after_default_30_days(self):
        draft = RegistrationDraft.from_mapping({
            "name": "Example Ltd",
            "website": "https://example.com",
            "domains": ["example.com"],
        })
        checked_at = datetime(2026, 10, 2, 20, 0, 0, tzinfo=timezone.utc)
        identity = build_organization_controlled_identity(
            draft,
            "NTH-000124",
            authorization_method="google_oidc+dns_txt",
            controlled_domain="example.com",
            now=checked_at,
        )
        domain_claim = identity["claims"][0]
        self.assertEqual(domain_claim["valid_from"], "2026-10-02T20:00:00Z")
        self.assertEqual(domain_claim["valid_until"], "2026-11-01T20:00:00Z")
        self.assertEqual(domain_claim["status"], "SOURCE-VERIFIED")
        from src.nothing_verify import evaluate_claim_validity
        self.assertEqual(
            evaluate_claim_validity(
                domain_claim,
                as_of=datetime(2026, 11, 1, 20, 0, 0, tzinfo=timezone.utc),
            )["state"],
            "EXPIRED",
        )

    def test_domain_control_validity_period_can_be_configured(self):
        draft = RegistrationDraft.from_mapping({"name": "Example Ltd", "domains": ["example.com"]})
        identity = build_organization_controlled_identity(
            draft,
            "NTH-000125",
            authorization_method="google_oidc+dns_txt",
            controlled_domain="example.com",
            now=datetime(2026, 10, 2, 20, 0, 0, tzinfo=timezone.utc),
            validity_days=7,
        )
        self.assertEqual(identity["claims"][0]["valid_until"], "2026-10-09T20:00:00Z")

    def test_domain_control_validity_period_rejects_out_of_range_values(self):
        draft = RegistrationDraft.from_mapping({"name": "Example Ltd", "domains": ["example.com"]})
        for invalid_days in (0, -1, 366, True, 2.5):
            with self.subTest(validity_days=invalid_days):
                with self.assertRaises(EnrollmentValidationError):
                    build_organization_controlled_identity(
                        draft,
                        "NTH-000126",
                        authorization_method="google_oidc+dns_txt",
                        controlled_domain="example.com",
                        validity_days=invalid_days,
                    )

    def test_domain_control_identity_rejects_naive_datetime(self):
        draft = RegistrationDraft.from_mapping({"name": "Example Ltd", "domains": ["example.com"]})
        with self.assertRaises(EnrollmentValidationError):
            build_organization_controlled_identity(
                draft,
                "NTH-000127",
                authorization_method="google_oidc+dns_txt",
                controlled_domain="example.com",
                now=datetime(2026, 10, 2, 20, 0, 0),
            )

    def test_wrong_domain_cannot_pass_apple_automatic_gate(self):
        principal = wallet_principal(
            subject="wallet-subject-2",
            address="0x2222222222222222222222222222222222222222",
        )
        decision = evaluate_official_claim(
            brand_name="Apple",
            requested_domain="example.com",
            domain_controlled=True,
            principal=principal,
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.state, "REQUIRES_AUTHORITATIVE_REVIEW")

    def test_direct_brand_domain_match_can_pass(self):
        principal = verify_google_workspace_principal(
            subject="google-sub-4",
            email="admin@apple.com",
            email_verified=True,
            hosted_domain="apple.com",
            expected_domain="apple.com",
        )
        decision = evaluate_official_claim(
            brand_name="Apple",
            requested_domain="apple.com",
            domain_controlled=True,
            principal=principal,
            website_url="https://www.apple.com",
        )
        self.assertTrue(decision.allowed)
        self.assertEqual(decision.state, "ORGANIZATION_CONTROLLED")

    def test_lookalike_multilabel_domain_requires_review(self):
        principal = wallet_principal(
            subject="wallet-subject-lookalike",
            address="0x4444444444444444444444444444444444444444",
        )
        decision = evaluate_official_claim(
            brand_name="Apple",
            requested_domain="apple.evil.example",
            domain_controlled=True,
            principal=principal,
            website_url="https://apple.evil.example",
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.state, "REQUIRES_AUTHORITATIVE_REVIEW")

    def test_website_outside_domain_rejected(self):
        principal = wallet_principal(
            subject="wallet-subject-3",
            address="0x3333333333333333333333333333333333333333",
        )
        decision = evaluate_official_claim(
            brand_name="Example",
            requested_domain="example.com",
            domain_controlled=True,
            principal=principal,
            website_url="https://example.evil.example",
        )
        self.assertFalse(decision.allowed)
        self.assertEqual(decision.state, "DOMAIN_MISMATCH")

    def test_siwe_message_binds_to_origin_and_nonce(self):
        message = build_siwe_message(
            domain="verqivia.example",
            address="0x1111111111111111111111111111111111111111",
            uri="https://verqivia.example/",
            chain_id=1,
            nonce="ABCDEFGH1234",
            issued_at="2026-10-02T20:00:00Z",
        )
        self.assertIn("verqivia.example wants you to sign in", message)
        self.assertIn("Nonce: ABCDEFGH1234", message)

    def test_siwe_message_is_expired_at_the_exact_expiration_time(self):
        from datetime import datetime, timedelta, timezone
        from eth_account import Account
        from eth_account.messages import encode_defunct
        from src.nothing_identity_control import verify_siwe_signature

        account = Account.create()
        issued = datetime(2026, 11, 28, 12, 0, 0, tzinfo=timezone.utc)
        expires = issued + timedelta(minutes=5)
        issued_text = issued.isoformat().replace("+00:00", "Z")
        expires_text = expires.isoformat().replace("+00:00", "Z")
        message = build_siwe_message(
            domain="verqivia.example",
            address=account.address,
            uri="https://verqivia.example/",
            chain_id=1,
            nonce="ABCDEFGH1234",
            issued_at=issued_text,
            expiration_time=expires_text,
        )
        signature = Account.sign_message(
            encode_defunct(text=message),
            private_key=account.key,
        ).signature.hex()
        with self.assertRaises(IdentityControlError):
            verify_siwe_signature(
                message=message,
                signature=signature,
                expected_domain="verqivia.example",
                expected_uri="https://verqivia.example/",
                expected_chain_id=1,
                expected_nonce="ABCDEFGH1234",
                now=expires,
            )

    def test_siwe_parser_rejects_duplicate_or_unknown_fields(self):
        import src.nothing_identity_control as module
        message = build_siwe_message(
            domain="verqivia.example",
            address="0x1111111111111111111111111111111111111111",
            uri="https://verqivia.example/",
            chain_id=1,
            nonce="ABCDEFGH1234",
            issued_at="2026-10-02T20:00:00Z",
        )
        with self.assertRaises(IdentityControlError):
            module._parse_siwe(message + "\nNonce: DIFFERENT123")
        with self.assertRaises(IdentityControlError):
            module._parse_siwe(message + "\nUnexpected: value")

    def test_signed_domain_challenge_expires_and_rejects_tampering(self):
        from datetime import datetime, timedelta, timezone
        from src.nothing_identity_control import issue_domain_challenge_token, verify_domain_challenge_token
        now = datetime(2026, 10, 2, 20, 0, 0, tzinfo=timezone.utc)
        challenge = issue_domain_challenge_token(
            "apple.com",
            "x" * 40,
            now=now,
            ttl_seconds=1800,
        )
        self.assertTrue(verify_domain_challenge_token(challenge.challenge, "apple.com", "x" * 40, now=now))
        self.assertFalse(verify_domain_challenge_token(challenge.challenge, "example.com", "x" * 40, now=now))
        expired = now + timedelta(seconds=1801)
        self.assertFalse(verify_domain_challenge_token(challenge.challenge, "apple.com", "x" * 40, now=expired))

    def test_google_id_token_signature_and_audience(self):
        import jwt
        from datetime import datetime, timedelta, timezone
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import rsa

        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        private_pem = private_key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        public_pem = private_key.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )

        class FakeSigningKey:
            key = public_pem

        class FakeJwks:
            def get_signing_key_from_jwt(self, token):
                return FakeSigningKey()

        now = datetime.now(timezone.utc)
        token = jwt.encode(
            {
                "iss": "https://accounts.google.com",
                "sub": "google-security-test",
                "aud": "client-test",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=5)).timestamp()),
                "email": "admin@apple.com",
                "email_verified": True,
                "hd": "apple.com",
                "nonce": "google-nonce-test",
            },
            private_pem,
            algorithm="RS256",
            headers={"kid": "test"},
        )
        claims = __import__("src.nothing_identity_control", fromlist=["verify_google_id_token"]).verify_google_id_token(
            token,
            client_id="client-test",
            expected_domain="apple.com",
            expected_nonce="google-nonce-test",
            jwks_client=FakeJwks(),
        )
        self.assertEqual(claims["email_domain"], "apple.com")
        self.assertEqual(claims["hosted_domain"], "apple.com")

        wrong_nonce = jwt.encode(
            {
                "iss": "https://accounts.google.com",
                "sub": "google-security-test",
                "aud": "client-test",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=5)).timestamp()),
                "email": "admin@apple.com",
                "email_verified": True,
                "hd": "apple.com",
                "nonce": "different-nonce",
            },
            private_pem,
            algorithm="RS256",
            headers={"kid": "test"},
        )
        with self.assertRaises(IdentityControlError):
            __import__("src.nothing_identity_control", fromlist=["verify_google_id_token"]).verify_google_id_token(
                wrong_nonce,
                client_id="client-test",
                expected_domain="apple.com",
                expected_nonce="google-nonce-test",
                jwks_client=FakeJwks(),
            )

        tampered = token[:-1] + ("a" if token[-1] != "a" else "b")
        with self.assertRaises(IdentityControlError):
            __import__("src.nothing_identity_control", fromlist=["verify_google_id_token"]).verify_google_id_token(
                tampered,
                client_id="client-test",
                expected_domain="apple.com",
                jwks_client=FakeJwks(),
            )

        personal = jwt.encode(
            {
                "iss": "https://accounts.google.com",
                "sub": "google-personal-test",
                "aud": "client-test",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=5)).timestamp()),
                "email": "someone@gmail.com",
                "email_verified": True,
                "hd": None,
            },
            private_pem,
            algorithm="RS256",
            headers={"kid": "test"},
        )
        with self.assertRaises(IdentityControlError):
            __import__("src.nothing_identity_control", fromlist=["verify_google_id_token"]).verify_google_id_token(
                personal,
                client_id="client-test",
                expected_domain="apple.com",
                jwks_client=FakeJwks(),
            )

    def test_google_multi_audience_requires_matching_authorized_party(self):
        import jwt
        from datetime import datetime, timedelta, timezone
        from cryptography.hazmat.primitives.serialization import (
            Encoding,
            PrivateFormat,
            PublicFormat,
            NoEncryption,
        )
        from cryptography.hazmat.primitives.asymmetric import rsa

        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_pem = private_key.public_key().public_bytes(
            Encoding.PEM,
            PublicFormat.SubjectPublicKeyInfo,
        )

        class FakeSigningKey:
            key = public_pem

        class FakeJwks:
            def get_signing_key_from_jwt(self, token):
                return FakeSigningKey()

        now = datetime.now(timezone.utc)
        token = jwt.encode(
            {
                "iss": "https://accounts.google.com",
                "sub": "google-multi-aud",
                "aud": ["client-test", "other-client"],
                "azp": "other-client",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(minutes=5)).timestamp()),
                "email": "admin@apple.com",
                "email_verified": True,
                "hd": "apple.com",
            },
            private_key.private_bytes(
                Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()
            ),
            algorithm="RS256",
            headers={"kid": "test"},
        )
        with self.assertRaises(IdentityControlError):
            __import__("src.nothing_identity_control", fromlist=["verify_google_id_token"]).verify_google_id_token(
                token,
                client_id="client-test",
                expected_domain="apple.com",
                jwks_client=FakeJwks(),
            )

    def test_idn_domain_normalizes_to_ascii(self):
        self.assertEqual(normalize_domain("münich.example"), "xn--mnich-kva.example")

if __name__ == "__main__":
    unittest.main()