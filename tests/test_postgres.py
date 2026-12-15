import copy
import json
import os
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

from src.nothing_billing import ConfirmationPolicy, SubscriptionBillingService
from src.nothing_payments import PaymentObservation, chain_event_key
from src.nothing_postgres import PostgreSQLNothingStore
from src.nothing_store import ConflictError, NotFoundError

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(
    os.getenv("NOTHING_TEST_POSTGRES_DSN"),
    "requires NOTHING_TEST_POSTGRES_DSN",
)
class PostgreSQLPersistenceIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dsn = os.environ["NOTHING_TEST_POSTGRES_DSN"]

    def setUp(self):
        self.store = PostgreSQLNothingStore(
            self.dsn,
            min_size=1,
            max_size=6,
            pool_timeout=5,
            statement_timeout_ms=15000,
            lock_timeout_ms=5000,
            serialization_retries=5,
            retry_backoff_seconds=0.01,
            auto_migrate=True,
        )
        self.store.import_json_bundle(ROOT, actor="postgres-integration")

    def tearDown(self):
        self.store.close()

    def make_bundle(self):
        identity = copy.deepcopy(
            self.store.get_identity("NTH-000001").record
        )
        identity["nothing_id"] = "NTH-777777"
        identity["subject"]["name"] = "PostgreSQL Concurrency Test"

        claim_id = "CLM-777777"
        evidence_id = "EVD-777777"
        event_id = "VER-777777"
        identity["claims"][0]["claim_id"] = claim_id

        evidence = copy.deepcopy(
            self.store.get_evidence("EVD-000001").record
        )
        evidence["evidence_id"] = evidence_id

        event = copy.deepcopy(
            self.store.get_event("VER-000001").record
        )
        event["event_id"] = event_id
        event["subject"] = identity["nothing_id"]
        event["claim_id"] = claim_id
        event["evidence"] = [evidence_id]

        return {
            "identities": [identity],
            "evidence": [evidence],
            "verification_events": [event],
        }

    def test_portal_pilot_drafts_are_private_and_idempotent(self):
        actor = "postgres-pilot-" + uuid.uuid4().hex
        key = "pilot-submit-" + uuid.uuid4().hex
        draft_id = str(uuid.uuid4())
        payload = {
            "stage": "PILOT_DRAFT",
            "registration": {"name": "Synthetic PG Pilot", "domains": ["example.com"]},
            "readiness": {"production_identity_created": False},
        }
        fingerprint = __import__("hashlib").sha256(
            json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()

        first = self.store.submit_pilot_draft(
            actor=actor, draft_id=draft_id, idempotency_key=key,
            request_sha256=fingerprint, payload=payload,
        )
        replay = self.store.submit_pilot_draft(
            actor=actor, draft_id=str(uuid.uuid4()), idempotency_key=key,
            request_sha256=fingerprint, payload=payload,
        )
        self.assertFalse(first["replayed"])
        self.assertTrue(replay["replayed"])
        self.assertEqual(first["draft_id"], replay["draft_id"])
        self.assertEqual(
            self.store.get_pilot_draft(actor=actor, draft_id=draft_id)["payload"],
            payload,
        )
        self.assertIsNone(
            self.store.get_pilot_draft(actor="different-actor", draft_id=draft_id)
        )
        with self.assertRaises(ConflictError):
            self.store.submit_pilot_draft(
                actor=actor, draft_id=str(uuid.uuid4()), idempotency_key=key,
                request_sha256="a" * 64, payload={"different": True},
            )

    def test_invoice_duration_is_snapshotted_at_creation(self):
        plan_code = "duration-snapshot-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        destination = "0x4444444444444444444444444444444444444444"
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="ETH",
            network="ethereum",
            asset_kind="native",
            amount_atomic=1_000,
            asset_decimals=18,
            destination=destination,
            routing_mode="unique_destination",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"ethereum": ConfirmationPolicy(
                required_confirmations=0,
                require_finality=True,
            )},
        )
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                "UPDATE subscription_plans SET duration_seconds = 7200 "
                "WHERE plan_code = %s",
                (plan_code,),
            )
        invoice = service.create_invoice(
            customer_ref="duration-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="duration-snapshot-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="billing-test",
            settlement_destination="0x0000000000000000000000000000000000000001",
            settlement_routing_mode="unique_destination",
        )
        # The price/plan is now changed again, but the purchased term is frozen.
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                "UPDATE subscription_plans SET duration_seconds = 10800 "
                "WHERE plan_code = %s",
                (plan_code,),
            )
        observation = PaymentObservation(
            network="ethereum",
            asset_code="ETH",
            asset_kind="native",
            destination=invoice.destination,
            amount_atomic=1_000,
            chain_event_key=chain_event_key(
                network="ethereum",
                tx_hash="0xduration-snapshot",
                asset_kind="native",
            ),
            tx_hash="0xduration-snapshot",
            block_reference="finalized",
            confirmation_count=10,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="trusted-test-indexer",
            routing_mode="unique_destination",
            routing_reference=None,
        )
        snapshot = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=observation,
            actor="trusted-test-indexer",
        )
        self.assertEqual(
            int(
                (
                    snapshot["entitlement"]["expires_at"]
                    - snapshot["entitlement"]["starts_at"]
                ).total_seconds()
            ),
            7200,
        )

    def test_payment_worker_checkpoint_rejects_empty_hash(self):
        with self.assertRaises(ValueError):
            self.store.set_payment_worker_checkpoint(
                "checkpoint-empty-hash",
                "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2",
                last_tx_hash="",
                last_ledger_index=1,
            )

    def test_payment_worker_checkpoint_cannot_move_backwards(self):
        worker = "checkpoint-test"
        account = "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2"
        self.store.set_payment_worker_checkpoint(
            worker,
            account,
            last_tx_hash="TX-200",
            last_ledger_index=200,
        )
        with self.assertRaises(ConflictError):
            self.store.set_payment_worker_checkpoint(
                worker,
                account,
                last_tx_hash="TX-199",
                last_ledger_index=199,
            )
        with self.assertRaises(ConflictError):
            self.store.set_payment_worker_checkpoint(
                worker,
                "rNEWACCOUNT",
                last_tx_hash="TX-201",
                last_ledger_index=201,
            )
        checkpoint = self.store.get_payment_worker_checkpoint(worker, account)
        self.assertEqual(checkpoint["last_tx_hash"], "TX-200")
        self.assertEqual(checkpoint["last_ledger_index"], 200)

    def test_payment_allocation_cannot_exceed_event_amount(self):
        payment_event_id = uuid.uuid4()
        invoice_id = uuid.uuid4()
        plan_code = "allocation-guard-" + uuid.uuid4().hex[:12]
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                """
                INSERT INTO subscription_plans(plan_code, duration_seconds, status)
                VALUES (%s, 3600, 'active')
                """,
                (plan_code,),
            )
            connection.execute(
                """
                INSERT INTO billing_invoices(
                    invoice_id, customer_ref, plan_code,
                    asset_code, network, asset_kind, asset_contract,
                    amount_atomic, asset_decimals, destination,
                    routing_mode, routing_reference, plan_duration_seconds,
                    status, client_idempotency_key, expires_at, quote_json
                ) VALUES (
                    %s, 'allocation-customer', %s,
                    'XRP', 'xrpl', 'xrp', NULL,
                    100, 6,
                    'r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2',
                    'xrp_destination_tag', '9002', 3600,
                    'open', %s, NOW() + INTERVAL '10 minutes', %s
                )
                """,
                (
                    invoice_id,
                    plan_code,
                    "allocation-" + uuid.uuid4().hex,
                    json.dumps({"plan_code": plan_code, "duration_seconds": 3600}),
                ),
            )
            connection.execute(
                """
                INSERT INTO payment_events(
                    payment_event_id, network, asset_code, asset_kind,
                    destination, amount_atomic, chain_event_key, tx_hash,
                    confirmation_count, finality_status, success, source,
                    first_observed_at, last_observed_at,
                    routing_mode, routing_reference
                ) VALUES (
                    %s, 'xrpl', 'XRP', 'xrp',
                    'r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2',
                    100, %s, %s, 1, 'final', TRUE, 'test',
                    NOW(), NOW(), 'xrp_destination_tag', '9002'
                )
                """,
                (
                    payment_event_id,
                    "test-allocation-" + uuid.uuid4().hex,
                    "test-tx-" + uuid.uuid4().hex,
                ),
            )
        with self.assertRaises(Exception):
            with self.store._transaction(retryable=True) as connection:
                connection.execute(
                    """
                    INSERT INTO payment_allocations(
                        payment_event_id, invoice_id, allocated_atomic
                    ) VALUES (%s, %s, 99)
                    """,
                    (payment_event_id, invoice_id),
                )

    def test_payment_role_has_only_required_billing_privileges(self):
        with self.store._pool.connection() as connection:
            allowed = connection.execute(
                """
                SELECT
                  has_table_privilege(
                    'nothing_payment',
                    'payment_events',
                    'SELECT,INSERT,UPDATE'
                  ) AS payment_events,
                  has_table_privilege(
                    'nothing_payment',
                    'billing_invoices',
                    'SELECT,UPDATE'
                  ) AS billing_invoices,
                  has_table_privilege(
                    'nothing_payment',
                    'payment_allocations',
                    'SELECT,INSERT'
                  ) AS payment_allocations,
                  has_table_privilege(
                    'nothing_payment',
                    'subscription_entitlements',
                    'SELECT,INSERT,UPDATE'
                  ) AS entitlements,
                  has_table_privilege(
                    'nothing_payment',
                    'payment_worker_checkpoints',
                    'SELECT,INSERT,UPDATE'
                  ) AS checkpoints,
                  has_table_privilege(
                    'nothing_payment',
                    'identity_heads',
                    'UPDATE'
                  ) AS identity_heads_update
                """
            ).fetchone()

        self.assertTrue(allowed["payment_events"])
        self.assertTrue(allowed["billing_invoices"])
        self.assertTrue(allowed["payment_allocations"])
        self.assertTrue(allowed["entitlements"])
        self.assertTrue(allowed["checkpoints"])
        self.assertFalse(allowed["identity_heads_update"])

    def test_payment_runtime_privileges_are_column_limited(self):
        with self.store._pool.connection() as connection:
            row = connection.execute(
                """
                SELECT
                    has_column_privilege(
                        'nothing_payment',
                        'billing_invoices',
                        'status',
                        'UPDATE'
                    ) AS invoice_status_update,
                    has_column_privilege(
                        'nothing_payment',
                        'billing_invoices',
                        'quote_json',
                        'UPDATE'
                    ) AS invoice_quote_update,
                    has_column_privilege(
                        'nothing_payment',
                        'payment_events',
                        'finality_status',
                        'UPDATE'
                    ) AS payment_finality_update,
                    has_column_privilege(
                        'nothing_payment',
                        'payment_events',
                        'amount_atomic',
                        'UPDATE'
                    ) AS payment_amount_update,
                    has_column_privilege(
                        'nothing_payment',
                        'subscription_entitlements',
                        'status',
                        'UPDATE'
                    ) AS entitlement_status_update,
                    has_column_privilege(
                        'nothing_payment',
                        'subscription_entitlements',
                        'expires_at',
                        'UPDATE'
                    ) AS entitlement_expiry_update,
                    has_column_privilege(
                        'nothing_payment',
                        'payment_worker_checkpoints',
                        'last_ledger_index',
                        'UPDATE'
                    ) AS checkpoint_ledger_update,
                    has_column_privilege(
                        'nothing_payment',
                        'payment_worker_checkpoints',
                        'account',
                        'UPDATE'
                    ) AS checkpoint_account_update
                """
            ).fetchone()
        self.assertTrue(row["invoice_status_update"])
        self.assertFalse(row["invoice_quote_update"])
        self.assertTrue(row["payment_finality_update"])
        self.assertFalse(row["payment_amount_update"])
        self.assertTrue(row["entitlement_status_update"])
        self.assertFalse(row["entitlement_expiry_update"])
        self.assertTrue(row["checkpoint_ledger_update"])
        self.assertFalse(row["checkpoint_account_update"])

    def test_payment_worker_checkpoint_guard_is_database_enforced(self):
        worker = "checkpoint-db-guard"
        account = "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2"
        self.store.set_payment_worker_checkpoint(
            worker,
            account,
            last_tx_hash="TX-200",
            last_ledger_index=200,
        )
        with self.store._pool.connection() as connection:
            with self.assertRaises(Exception) as context:
                connection.execute(
                    """
                    UPDATE payment_worker_checkpoints
                    SET last_ledger_index = 199
                    WHERE worker_name = %s
                    """,
                    (worker,),
                )
            self.assertIn("checkpoint cannot move backwards", str(context.exception).lower())

    def test_payment_worker_checkpoint_account_is_database_immutable(self):
        worker = "checkpoint-account-db-guard"
        account = "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2"
        self.store.set_payment_worker_checkpoint(
            worker,
            account,
            last_tx_hash="TX-200",
            last_ledger_index=200,
        )
        with self.store._pool.connection() as connection:
            with self.assertRaises(Exception) as context:
                connection.execute(
                    """
                    UPDATE payment_worker_checkpoints
                    SET account = 'rNEWACCOUNT'
                    WHERE worker_name = %s
                    """,
                    (worker,),
                )
            self.assertIn("checkpoint identity is immutable", str(context.exception).lower())

    def test_readiness_fails_when_schema_history_has_a_gap(self):
        with self.store._pool.connection() as connection:
            connection.execute(
                "DELETE FROM schema_migrations WHERE version = %s",
                (12,),
            )
        try:
            self.assertFalse(self.store.health())
        finally:
            with self.store._transaction(retryable=True) as connection:
                connection.execute(
                    "INSERT INTO schema_migrations(version) VALUES (%s) "
                    "ON CONFLICT (version) DO NOTHING",
                    (12,),
                )
        self.assertTrue(self.store.health())


    def test_readiness_fails_when_schema_version_is_behind(self):
        with self.store._pool.connection() as connection:
            connection.execute(
                "DELETE FROM schema_migrations WHERE version = %s",
                (13,),
            )
        try:
            self.assertFalse(self.store.health())
        finally:
            with self.store._pool.connection() as connection:
                connection.execute(
                    "INSERT INTO schema_migrations(version) VALUES (%s) "
                    "ON CONFLICT (version) DO NOTHING",
                    (13,),
                )
        self.assertTrue(self.store.health())

    def test_company_review_email_response_requires_independent_admin_confirmation(self):
        import hashlib
        import re

        from src.nothing_company_review import (
            get_admin_company_review_request,
            get_company_review_details,
            get_public_company_review_status,
            list_admin_company_review_requests,
            resolve_company_review_request,
            send_company_review_code,
            send_company_review_invitation,
            submit_company_review_response,
        )

        request_id = None
        record_id = "NTH-EMAIL-TEST-" + uuid.uuid4().hex[:8].upper()
        admin_token = "admin-" + uuid.uuid4().hex + uuid.uuid4().hex
        review_secret = "review-" + uuid.uuid4().hex + uuid.uuid4().hex
        captured_emails = []

        class FakeProviderResponse:
            status = 200

            def __init__(self, message_id):
                self.body = json.dumps({"id": message_id}).encode("utf-8")

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self, _limit=-1):
                return self.body

        def fake_urlopen(request, timeout=12):
            del timeout
            captured_emails.append(json.loads(request.data.decode("utf-8")))
            return FakeProviderResponse("test-provider-" + str(len(captured_emails)))

        def cleanup():
            if request_id is None:
                return
            import psycopg

            # unittest tearDown has already closed self.store by the time addCleanup runs.
            with psycopg.connect(self.dsn, autocommit=True) as connection:
                connection.execute(
                    "DELETE FROM company_confirmation_events WHERE request_id=%s",
                    (request_id,),
                )
                connection.execute(
                    "DELETE FROM company_confirmation_requests WHERE request_id=%s",
                    (request_id,),
                )

        self.addCleanup(cleanup)
        env = {
            "NOTHING_POSTGRES_DSN": self.dsn,
            "NOTHING_POSTGRES_AUTO_MIGRATE": "false",
            "NOTHING_POSTGRES_POOL_MIN_SIZE": "1",
            "NOTHING_POSTGRES_POOL_MAX_SIZE": "3",
            "NOTHING_COMPANY_REVIEW_ADMIN_TOKEN": admin_token,
            "NOTHING_COMPANY_REVIEW_SECRET": review_secret,
            "NOTHING_COMPANY_REVIEW_ENABLED": "true",
            "NOTHING_COMPANY_REVIEW_SENDER_DOMAIN": "verqivia.example",
            "RESEND_API_KEY": "re_test_integration_key",
            "NOTHING_EMAIL_FROM": "VERQIVIA <reviews@verqivia.example>",
            "NOTHING_PUBLIC_SITE_ORIGIN": "https://asnad68.github.io/VERQIVIA",
        }
        payload = {
            "organization": "Example Corporation",
            "organization_domain": "example.com",
            "recipient_email": "corporate@example.com",
            "record_id": record_id,
            "record_url": "https://asnad68.github.io/VERQIVIA/verify.html?id=example",
            "claims": [
                {
                    "claim_id": "CLM-EMAIL-1",
                    "statement": "The example organization uses example.com as its public domain.",
                    "source_urls": ["https://example.com/"],
                },
                {
                    "claim_id": "CLM-EMAIL-2",
                    "statement": "A second claim that the reviewer does not confirm.",
                    "source_urls": ["https://example.com/about"],
                },
            ],
        }

        with patch.dict(os.environ, env), patch(
            "src.nothing_company_review.urllib.request.urlopen",
            side_effect=fake_urlopen,
        ):
            invitation = send_company_review_invitation("Bearer " + admin_token, payload)
            request_id = invitation["request_id"]
            self.assertEqual(invitation["status"], "SENT")
            self.assertEqual(invitation["claim_count"], 2)
            self.assertEqual(len(captured_emails), 1)

            review_url = re.search(
                r"(https://[^\s]+/company-review\.html#[^\s]+)",
                captured_emails[0]["text"],
            ).group(1)
            fragment = parse_qs(urlparse(review_url).fragment)
            invitation_token = fragment["token"][0]
            invitation_id = fragment["request_id"][0]
            self.assertEqual(invitation_id, invitation["request_id"])
            with self.store._pool.connection() as connection:
                stored = connection.execute(
                    "SELECT token_sha256 FROM company_confirmation_requests WHERE request_id=%s",
                    (invitation_id,),
                ).fetchone()
            self.assertEqual(stored["token_sha256"], hashlib.sha256(invitation_token.encode()).hexdigest())
            self.assertNotEqual(stored["token_sha256"], invitation_token)

            details = get_company_review_details({
                "request_id": invitation_id,
                "token": invitation_token,
            })
            self.assertEqual(details["organization_domain"], "example.com")
            self.assertEqual(len(details["claims"]), 2)

            code_result = send_company_review_code({
                "request_id": invitation_id,
                "token": invitation_token,
                "reviewer_email": "reviewer@example.com",
            })
            self.assertEqual(code_result["status"], "code_sent")
            self.assertEqual(len(captured_emails), 2)
            code_match = re.search(r"review code is ([0-9]{8})", captured_emails[1]["text"])
            self.assertIsNotNone(code_match)
            one_time_code = code_match.group(1)

            response = submit_company_review_response({
                "request_id": invitation_id,
                "token": invitation_token,
                "code": one_time_code,
                "reviewer_name": "Example Reviewer",
                "reviewer_role": "Corporate Communications",
                "authority_declared": True,
                "responses": [
                    {"claim_id": "CLM-EMAIL-1", "decision": "confirm", "correction": ""},
                    {"claim_id": "CLM-EMAIL-2", "decision": "unable", "correction": ""},
                ],
            })
            self.assertEqual(response["status"], "RESPONSE_RECEIVED_UNVERIFIED")

            before_admin_review = get_public_company_review_status(record_id)
            self.assertEqual(before_admin_review["status"], "RESPONSE_RECEIVED_UNVERIFIED")
            self.assertEqual(before_admin_review["confirmed_claims"], [])

            queue = list_admin_company_review_requests(
                "Bearer " + admin_token, "RESPONSE_RECEIVED_UNVERIFIED"
            )
            self.assertTrue(any(item["request_id"] == invitation_id for item in queue["requests"]))
            admin_record = get_admin_company_review_request("Bearer " + admin_token, invitation_id)
            self.assertEqual(admin_record["status"], "RESPONSE_RECEIVED_UNVERIFIED")
            self.assertEqual(admin_record["response"]["reviewer_email_hash"], hashlib.sha256(
                "reviewer@example.com".encode()
            ).hexdigest())

            resolved = resolve_company_review_request("Bearer " + admin_token, {
                "request_id": invitation_id,
                "decision": "confirm",
                "confirmed_claim_ids": ["CLM-EMAIL-1"],
                "authority_evidence_url": "https://example.com/corporate",
                "review_note": "Checked the official company record and independently validated the reviewer.",
            })
            self.assertEqual(resolved["status"], "COMPANY_CONFIRMED")
            self.assertEqual(resolved["confirmed_claim_ids"], ["CLM-EMAIL-1"])

            public = get_public_company_review_status(record_id)
            self.assertEqual(public["status"], "COMPANY_CONFIRMED")
            self.assertEqual([claim["claim_id"] for claim in public["confirmed_claims"]], ["CLM-EMAIL-1"])
            self.assertEqual(public["authority_evidence_url"], "https://example.com/corporate")
            self.assertIn("not a general endorsement", public["message"])

            revoked = resolve_company_review_request("Bearer " + admin_token, {
                "request_id": invitation_id,
                "decision": "revoke",
                "confirmed_claim_ids": [],
                "authority_evidence_url": "",
                "review_note": "The company confirmation is revoked after a follow-up evidence review.",
            })
            self.assertEqual(revoked["status"], "REVOKED")
            public_after_revoke = get_public_company_review_status(record_id)
            self.assertEqual(public_after_revoke["status"], "REVOKED")
            self.assertEqual(public_after_revoke["confirmed_claims"], [])

    def test_migrations_and_basic_reads(self):
        with self.store._pool.connection() as connection:
            row = connection.execute(
                "SELECT MAX(version) AS version FROM schema_migrations"
            ).fetchone()
        self.assertEqual(row["version"], 19)

        identity = self.store.get_identity("NTH-000001")
        self.assertEqual(identity.record["nothing_id"], "NTH-000001")
        self.assertTrue(self.store.health())

    def test_authorized_ingestion_rolls_back_authorization_on_post_consume_failure(self):
        from datetime import datetime, timedelta, timezone

        now = datetime.now(timezone.utc).replace(microsecond=0)
        now_iso = now.isoformat().replace("+00:00", "Z")
        expires = (now + timedelta(minutes=5)).isoformat().replace("+00:00", "Z")
        registration_digest = "d" * 64
        challenge_id = "33333333-3333-4333-8333-333333333333"

        self.store.create_auth_challenge(
            challenge_id=challenge_id,
            purpose="google_oidc",
            nonce="pg-atomic-nonce",
            wallet_address=None,
            domain="example.com",
            uri="https://example.com",
            chain_id=1,
            message_sha256="e" * 64,
            issued_at=now_iso,
            expires_at=expires,
            actor="pg-test-auth",
        )
        self.store.authorize_google_challenge(
            challenge_id,
            nonce="pg-atomic-nonce",
            message_sha256="e" * 64,
            authorization={
                "registration_digest": registration_digest,
                "domain": "example.com",
            },
            now=now_iso,
            actor="pg-test-auth",
        )

        bundle = self.make_bundle()
        original = self.store._consume_auth_authorization_in_connection

        def consume_then_fail(connection, challenge, **kwargs):
            original(connection, challenge, **kwargs)
            raise RuntimeError("forced post-consume failure")

        self.store._consume_auth_authorization_in_connection = consume_then_fail
        try:
            with self.assertRaises(RuntimeError):
                self.store.ingest_bundle(
                    bundle,
                    actor="pg-atomic",
                    idempotency_key="pg-atomic-ingestion",
                    request_sha256="f" * 64,
                    ingestion_id="33333333-3333-4333-8333-333333333333",
                    authorization_challenge_id=challenge_id,
                    authorization_registration_digest=registration_digest,
                    authorization_wallet_address=None,
                )
        finally:
            self.store._consume_auth_authorization_in_connection = original

        challenge = self.store.get_auth_challenge(challenge_id)
        self.assertIsNone(challenge["registration_consumed_at"])
        with self.assertRaises(NotFoundError):
            self.store.get_identity("NTH-777777")

    def test_concurrent_same_idempotency_key_has_one_commit(self):
        bundle = self.make_bundle()
        key = "postgres-concurrent-ingestion"
        request_hash = "a" * 64

        def submit(index):
            return self.store.ingest_bundle(
                bundle,
                actor="postgres-concurrent-writer",
                idempotency_key=key,
                request_sha256=request_hash,
                ingestion_id=f"22222222-2222-4222-8222-{index:012d}",
            )

        with ThreadPoolExecutor(max_workers=4) as executor:
            results = list(executor.map(submit, range(1, 5)))

        ingestion_ids = {result.data["ingestion_id"] for result in results}
        self.assertEqual(len(ingestion_ids), 1)
        self.assertEqual(
            self.store.get_identity("NTH-777777").revision,
            1,
        )

        with self.store._pool.connection() as connection:
            identity_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM identity_revisions
                WHERE nothing_id = 'NTH-777777'
                """
            ).fetchone()["count"]
            event_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM verification_events
                WHERE event_id = 'VER-777777'
                """
            ).fetchone()["count"]
            evidence_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM evidence
                WHERE evidence_id = 'EVD-777777'
                """
            ).fetchone()["count"]

        self.assertEqual(identity_count, 1)
        self.assertEqual(event_count, 1)
        self.assertEqual(evidence_count, 1)

    def test_concurrent_identity_updates_do_not_lose_revisions(self):
        base = self.store.get_identity("NTH-000001").record

        def update(index):
            identity = copy.deepcopy(base)
            identity["subject"]["name"] = f"Concurrent Revision {index}"
            return self.store.put_identity(
                identity,
                actor="postgres-concurrent-update",
            )

        with ThreadPoolExecutor(max_workers=4) as executor:
            revisions = list(executor.map(update, range(1, 5)))

        self.assertEqual(sorted(revisions), [2, 3, 4, 5])
        self.assertEqual(
            self.store.get_identity("NTH-000001").revision,
            5,
        )

    def test_concurrent_settlements_extend_same_entitlement_chain(self):
        plan_code = "concurrent-renewal-" + uuid.uuid4().hex[:12]
        price_ids = [str(uuid.uuid4()), str(uuid.uuid4())]
        destination = "0x3333333333333333333333333333333333333333"
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                """
                INSERT INTO subscription_plans(
                    plan_code, duration_seconds, status
                ) VALUES (%s, %s, 'active')
                """,
                (plan_code, 3600),
            )
            for price_id in price_ids:
                connection.execute(
                    """
                    INSERT INTO billing_prices(
                        price_id, plan_code, asset_code, network, asset_kind,
                        asset_contract, amount_atomic, asset_decimals,
                        destination, active, routing_mode
                    ) VALUES (
                        %s, %s, 'ETH', 'ethereum', 'native',
                        NULL, 1000, 18, %s, TRUE, 'unique_destination'
                    )
                    """,
                    (price_id, plan_code, destination),
                )

        service = SubscriptionBillingService(
            self.store,
            policies={"ethereum": ConfirmationPolicy(
                required_confirmations=0,
                require_finality=True,
            )},
        )
        invoices = [
            service.create_invoice(
                customer_ref="concurrent-customer",
                plan_code=plan_code,
                price_id=price_id,
                client_idempotency_key=f"concurrent-{idx}",
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
                actor="billing-test",
                settlement_destination=f"0x{idx + 4:040x}",
                settlement_routing_mode="unique_destination",
            )
            for idx, price_id in enumerate(price_ids)
        ]

        def settle(idx):
            invoice = invoices[idx]
            return service.settle_observation(
                invoice_id=invoice.invoice_id,
                observation=PaymentObservation(
                    network="ethereum",
                    asset_code="ETH",
                    asset_kind="native",
                    destination=invoice.destination,
                    amount_atomic=1000,
                    chain_event_key=chain_event_key(
                        network="ethereum",
                        tx_hash=f"0xconcurrent-{idx}",
                        asset_kind="native",
                    ),
                    tx_hash=f"0xconcurrent-{idx}",
                    block_reference=f"0xblock-{idx}",
                    confirmation_count=10,
                    finality_status="final",
                    success=True,
                    observed_at=datetime.now(timezone.utc),
                    source="test-indexer",
                    routing_mode="unique_destination",
                    routing_reference=None,
                ),
                actor="test-indexer",
            )

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(settle, range(2)))

        self.assertTrue(all(result["status"] == "paid" for result in results))
        with self.store._pool.connection() as connection:
            row = connection.execute(
                """
                SELECT COUNT(*) AS count, MAX(expires_at) - MIN(starts_at) AS span
                FROM subscription_entitlements
                WHERE customer_ref = %s
                  AND plan_code = %s
                """,
                ("concurrent-customer", plan_code),
            ).fetchone()
        self.assertEqual(row["count"], 2)
        self.assertEqual(int(row["span"].total_seconds()), 7200)

    def test_payment_settlement_activates_entitlement_once(self):
        service = SubscriptionBillingService(
            self.store,
            policies={
                "ethereum": ConfirmationPolicy(
                    required_confirmations=0,
                    require_finality=True,
                )
            },
        )
        plan_code = "payment-test-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())

        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                """
                INSERT INTO subscription_plans(
                    plan_code, duration_seconds, status
                ) VALUES (%s, %s, 'active')
                """,
                (plan_code, 30 * 86400),
            )
            connection.execute(
                """
                INSERT INTO billing_prices(
                    price_id, plan_code, asset_code, network, asset_kind,
                    asset_contract, amount_atomic, asset_decimals,
                    destination, active
                ) VALUES (
                    %s, %s, 'ETH', 'ethereum', 'native',
                    NULL, %s, 18, %s, TRUE
                )
                """,
                (
                    price_id,
                    plan_code,
                    10**15,
                    "0xE1c90171271B5325beE02592ACc50A510448d03E",
                ),
            )

        invoice = service.create_invoice(
            customer_ref="customer-payment-test",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="invoice-once",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="test-billing",
            settlement_destination="0xUniqueTestDepositAddress",
            settlement_routing_mode="unique_destination",
        )

        observation = PaymentObservation(
            network="ethereum",
            asset_code="ETH",
            asset_kind="native",
            destination=invoice.destination,
            amount_atomic=10**15,
            chain_event_key=chain_event_key(
                network="ethereum",
                tx_hash="0xpaymenttest",
                asset_kind="native",
            ),
            tx_hash="0xpaymenttest",
            block_reference="finalized",
            confirmation_count=1,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="trusted-test-indexer",
            routing_mode="unique_destination",
            routing_reference=None,
        )

        first = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=observation,
            actor="trusted-test-indexer",
        )
        self.assertEqual(first["status"], "paid")
        self.assertIsNotNone(first["entitlement"])

        second = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=observation,
            actor="trusted-test-indexer",
        )
        self.assertEqual(second["entitlement"], first["entitlement"])

        with self.store._pool.connection() as connection:
            allocation_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM payment_allocations
                WHERE invoice_id = %s
                """,
                (invoice.invoice_id,),
            ).fetchone()["count"]
            entitlement_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM subscription_entitlements
                WHERE invoice_id = %s
                """,
                (invoice.invoice_id,),
            ).fetchone()["count"]

        self.assertEqual(allocation_count, 1)
        self.assertEqual(entitlement_count, 1)
        self.assertTrue(
            service.has_active_entitlement(
                customer_ref="customer-payment-test",
                plan_code=plan_code,
            )
        )
        service.require_active_entitlement(
            customer_ref="customer-payment-test",
            plan_code=plan_code,
        )


    def _insert_payment_plan(
        self,
        *,
        plan_code: str,
        price_id: str,
        asset_code: str,
        network: str,
        asset_kind: str,
        amount_atomic: int,
        asset_decimals: int,
        destination: str,
        routing_mode: str = "manual_shared",
    ) -> None:
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                """
                INSERT INTO subscription_plans(
                    plan_code, duration_seconds, status
                ) VALUES (%s, %s, 'active')
                """,
                (plan_code, 30 * 86400),
            )
            connection.execute(
                """
                INSERT INTO billing_prices(
                    price_id, plan_code, asset_code, network, asset_kind,
                    asset_contract, amount_atomic, asset_decimals,
                    destination, active, routing_mode
                ) VALUES (
                    %s, %s, %s, %s, %s,
                    NULL, %s, %s, %s, TRUE, %s
                )
                """,
                (
                    price_id,
                    plan_code,
                    asset_code,
                    network,
                    asset_kind,
                    amount_atomic,
                    asset_decimals,
                    destination,
                    routing_mode,
                ),
            )



    def test_xrp_payment_to_invoice_activates_entitlement_once(self):
        plan_code = "xrp-e2e-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        destination = "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2"
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="XRP",
            network="xrpl",
            asset_kind="xrp",
            amount_atomic=2_500_000,
            asset_decimals=6,
            destination=destination,
            routing_mode="xrp_destination_tag",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        )
        invoice = service.create_invoice(
            customer_ref="xrp-e2e-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="xrp-e2e-key-" + uuid.uuid4().hex,
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="billing-test",
        )

        tx_hash = "xrp-e2e-" + uuid.uuid4().hex
        observation = PaymentObservation(
            network="xrpl",
            asset_code="XRP",
            asset_kind="xrp",
            destination=invoice.destination,
            amount_atomic=2_500_000,
            chain_event_key=chain_event_key(
                network="xrpl",
                tx_hash=tx_hash,
                asset_kind="xrp",
            ),
            tx_hash=tx_hash,
            block_reference="100",
            confirmation_count=1,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="xrpl-test-adapter",
            routing_mode="xrp_destination_tag",
            routing_reference=invoice.routing_reference,
        )

        first = service.settle_discovered_observation(
            observation=observation,
            actor="xrpl-test-worker",
        )
        second = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=observation,
            actor="xrpl-test-worker-replay",
        )

        self.assertIsNotNone(first)
        self.assertIsNotNone(first["entitlement"])
        self.assertEqual(second["invoice_id"], invoice.invoice_id)
        self.assertEqual(second["status"], "paid")
        self.assertEqual(second["entitlement"]["status"], "active")

        with self.store._pool.connection() as connection:
            allocation_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM payment_allocations
                WHERE invoice_id = %s
                """,
                (invoice.invoice_id,),
            ).fetchone()["count"]
            entitlement_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM subscription_entitlements
                WHERE invoice_id = %s
                """,
                (invoice.invoice_id,),
            ).fetchone()["count"]

        self.assertEqual(allocation_count, 1)
        self.assertEqual(entitlement_count, 1)


    def test_manual_reconciliation_activates_entitlement_for_shared_payment(self):
        plan_code = "manual-reconcile-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        destination = "3ABUrDAmi6w9TRsHuwFgdcDBLvXUzbAfZY"
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="BTC",
            network="bitcoin",
            asset_kind="btc_utxo",
            amount_atomic=5_000,
            asset_decimals=8,
            destination=destination,
            routing_mode="manual_shared",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"bitcoin": ConfirmationPolicy(
                required_confirmations=6,
                require_finality=True,
            )},
        )
        invoice = service.create_invoice(
            customer_ref="manual-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="manual-reconcile-key",
            expires_at=datetime.now(timezone.utc) - timedelta(minutes=1),
            actor="billing-test",
        )

        event = PaymentObservation(
            network="bitcoin",
            asset_code="BTC",
            asset_kind="btc_utxo",
            destination=destination,
            amount_atomic=5_000,
            chain_event_key=chain_event_key(
                network="bitcoin",
                tx_hash="btc-manual-reconcile",
                asset_kind="btc_utxo",
                event_index=0,
            ),
            tx_hash="btc-manual-reconcile",
            block_reference="block-1",
            confirmation_count=6,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="bitcoin-core-test",
            routing_mode="manual_shared",
            routing_reference=None,
        )
        service.record_unmatched_observation(
            observation=event,
            actor="billing-test",
        )
        service.record_unmatched_observation(
            observation=event,
            actor="billing-test",
        )
        with self.store._pool.connection() as connection:
            audit_count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM billing_audit_log
                WHERE action = 'PAYMENT_UNMATCHED'
                  AND object_type = 'payment_event'
                  AND details_json LIKE %s
                """,
                ("%btc-manual-reconcile%",),
            ).fetchone()["count"]
        self.assertEqual(audit_count, 1)
        queue = service.list_unallocated_payments(limit=1000)
        matching = [item for item in queue if item["tx_hash"] == event.tx_hash]
        self.assertEqual(len(matching), 1)
        self.assertEqual(matching[0]["routing_reference"], event.routing_reference)

        with self.store._pool.connection() as connection:
            payment_event_id = connection.execute(
                """
                SELECT payment_event_id
                FROM payment_events
                WHERE chain_event_key = %s
                """,
                (event.chain_event_key,),
            ).fetchone()["payment_event_id"]

        snapshot = service.manual_reconcile_payment(
            payment_event_id=str(payment_event_id),
            invoice_id=invoice.invoice_id,
            actor="manual-reviewer",
        )
        remaining = service.list_unallocated_payments(limit=1000)
        self.assertFalse(
            any(item["tx_hash"] == event.tx_hash for item in remaining)
        )
        self.assertEqual(snapshot["status"], "paid")
        self.assertEqual(snapshot["received_atomic"], "5000")
        self.assertIsNotNone(snapshot["entitlement"])
        self.assertEqual(snapshot["entitlement"]["status"], "active")

    def test_automatic_settlement_does_not_reopen_review_required_invoice(self):
        plan_code = "review-state-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        destination = "0x1111111111111111111111111111111111111111"
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="ETH",
            network="ethereum",
            asset_kind="native",
            amount_atomic=1_000,
            asset_decimals=18,
            destination=destination,
            routing_mode="manual_shared",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"ethereum": ConfirmationPolicy(
                required_confirmations=0,
                require_finality=True,
            )},
        )
        invoice = service.create_invoice(
            customer_ref="review-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="review-state-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="billing-test",
        )
        event = PaymentObservation(
            network="ethereum",
            asset_code="ETH",
            asset_kind="native",
            destination=destination,
            amount_atomic=1_000,
            chain_event_key=chain_event_key(
                network="ethereum",
                tx_hash="0xreview-state",
                asset_kind="native",
            ),
            tx_hash="0xreview-state",
            block_reference="0xblock",
            confirmation_count=10,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="test-indexer",
            routing_mode="manual_shared",
            routing_reference=None,
        )
        first = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=event,
            actor="worker",
        )
        second = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=event,
            actor="worker",
        )
        self.assertEqual(first["status"], "review_required")
        self.assertEqual(second["status"], "review_required")
        self.assertIsNone(second["entitlement"])

    def test_expire_entitlements_changes_active_state_and_audits(self):
        plan_code = "entitlement-expiration-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="XRP",
            network="xrpl",
            asset_kind="xrp",
            amount_atomic=1_000_000,
            asset_decimals=6,
            destination="r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2",
            routing_mode="xrp_destination_tag",
        )
        entitlement_id = uuid.uuid4()
        now = datetime.now(timezone.utc)
        service = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        )
        invoice = service.create_invoice(
            customer_ref="entitlement-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="expire-entitlement-fixture",
            expires_at=now + timedelta(minutes=10),
            actor="billing-test",
        )
        invoice_id = uuid.UUID(invoice.invoice_id)
        with self.store._transaction(retryable=True) as connection:
            connection.execute(
                "UPDATE billing_invoices SET status = 'paid' WHERE invoice_id = %s",
                (invoice_id,),
            )
            connection.execute(
                """
                INSERT INTO subscription_entitlements(
                    entitlement_id, invoice_id, customer_ref, plan_code,
                    status, starts_at, expires_at, activated_at
                ) VALUES (
                    %s, %s, 'entitlement-customer', %s,
                    'active', %s, %s, %s
                )
                """,
                (
                    entitlement_id,
                    invoice_id,
                    plan_code,
                    now - timedelta(hours=2),
                    now - timedelta(minutes=1),
                    now - timedelta(hours=2),
                ),
            )

        changed = service.expire_entitlements(
            actor="entitlement-expiry-worker",
            now=now,
        )
        self.assertEqual(changed, 1)

        with self.store._pool.connection() as connection:
            row = connection.execute(
                """
                SELECT status
                FROM subscription_entitlements
                WHERE entitlement_id = %s
                """,
                (entitlement_id,),
            ).fetchone()
            audit = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM billing_audit_log
                WHERE object_id = %s
                  AND action = 'ENTITLEMENT_EXPIRED'
                """,
                (str(entitlement_id),),
            ).fetchone()

        self.assertEqual(row["status"], "expired")
        self.assertEqual(audit["count"], 1)
        self.assertFalse(
            service.has_active_entitlement(
                customer_ref="entitlement-customer",
                plan_code=plan_code,
                now=now,
            )
        )
        with self.assertRaises(ConflictError):
            service.require_active_entitlement(
                customer_ref="entitlement-customer",
                plan_code=plan_code,
                now=now,
            )

    def test_expire_invoices_changes_only_open_states_and_audits(self):
        plan_code = "expiration-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="XRP",
            network="xrpl",
            asset_kind="xrp",
            amount_atomic=1_000_000,
            asset_decimals=6,
            destination="r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2",
            routing_mode="xrp_destination_tag",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        )
        invoice = service.create_invoice(
            customer_ref="expiration-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="expiration-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=1),
            actor="billing-test",
        )
        changed = service.expire_invoices(
            actor="expiry-worker",
            now=datetime.now(timezone.utc) + timedelta(minutes=2),
        )
        self.assertEqual(changed, 1)
        snapshot = service.get_invoice(
            invoice_id=invoice.invoice_id,
            customer_ref="expiration-customer",
        )
        self.assertEqual(snapshot["status"], "expired")
        with self.store._pool.connection() as connection:
            count = connection.execute(
                """
                SELECT COUNT(*) AS count
                FROM billing_audit_log
                WHERE object_id = %s
                  AND action = 'INVOICE_EXPIRED'
                """,
                (invoice.invoice_id,),
            ).fetchone()["count"]
        self.assertEqual(count, 1)

    def test_xrp_invoice_idempotent_replay_keeps_generated_tag(self):
        plan_code = "xrp-replay-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        destination = "r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2"
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="XRP",
            network="xrpl",
            asset_kind="xrp",
            amount_atomic=2_500_000,
            asset_decimals=6,
            destination=destination,
            routing_mode="xrp_destination_tag",
        )

        first = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        ).create_invoice(
            customer_ref="xrp-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="xrp-replay-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="test-billing",
        )
        second = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        ).create_invoice(
            customer_ref="xrp-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="xrp-replay-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="test-billing",
        )

        self.assertEqual(second.invoice_id, first.invoice_id)
        self.assertEqual(second.routing_mode, "xrp_destination_tag")
        self.assertEqual(second.routing_reference, first.routing_reference)
        self.assertIsNotNone(first.routing_reference)

    def test_billing_invoice_idempotency_fingerprint_conflict(self):
        plan_code = "fingerprint-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="XRP",
            network="xrpl",
            asset_kind="xrp",
            amount_atomic=2_500_000,
            asset_decimals=6,
            destination="r9LCAZDtwe8qeCv5X3BtD9ziBeqENLzCy2",
            routing_mode="xrp_destination_tag",
        )
        service = SubscriptionBillingService(
            self.store,
            policies={"xrpl": ConfirmationPolicy(
                required_confirmations=1,
                require_finality=True,
            )},
        )
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)
        service.create_invoice(
            customer_ref="fingerprint-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="fingerprint-key",
            expires_at=expires_at,
            actor="test-billing",
            client_request_fingerprint="a" * 64,
        )
        with self.assertRaises(ConflictError):
            service.create_invoice(
                customer_ref="fingerprint-customer",
                plan_code=plan_code,
                price_id=price_id,
                client_idempotency_key="fingerprint-key",
                expires_at=expires_at,
                actor="test-billing",
                client_request_fingerprint="b" * 64,
            )

    def test_final_payment_status_cannot_downgrade_on_stale_observation(self):
        service = SubscriptionBillingService(
            self.store,
            policies={"ethereum": ConfirmationPolicy(
                required_confirmations=0,
                require_finality=True,
            )},
        )
        plan_code = "finality-" + uuid.uuid4().hex[:12]
        price_id = str(uuid.uuid4())
        self._insert_payment_plan(
            plan_code=plan_code,
            price_id=price_id,
            asset_code="ETH",
            network="ethereum",
            asset_kind="native",
            amount_atomic=10**15,
            asset_decimals=18,
            destination="0x1111111111111111111111111111111111111111",
            routing_mode="unique_destination",
        )
        invoice = service.create_invoice(
            customer_ref="finality-customer",
            plan_code=plan_code,
            price_id=price_id,
            client_idempotency_key="finality-key",
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            actor="test-billing",
            settlement_destination="0x2222222222222222222222222222222222222222",
            settlement_routing_mode="unique_destination",
        )

        observation = PaymentObservation(
            network="ethereum",
            asset_code="ETH",
            asset_kind="native",
            destination=invoice.destination,
            amount_atomic=10**15,
            chain_event_key=chain_event_key(
                network="ethereum",
                tx_hash="0xfinality",
                asset_kind="native",
            ),
            tx_hash="0xfinality",
            block_reference="0xblock-final",
            confirmation_count=12,
            finality_status="final",
            success=True,
            observed_at=datetime.now(timezone.utc),
            source="test-indexer",
            routing_mode="unique_destination",
            routing_reference=None,
        )
        service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=observation,
            actor="test-indexer",
        )

        stale = PaymentObservation(
            **{
                **observation.__dict__,
                "block_reference": "0xblock-stale",
                "confirmation_count": 3,
                "finality_status": "confirmed",
                "observed_at": datetime.now(timezone.utc),
            }
        )
        result = service.settle_observation(
            invoice_id=invoice.invoice_id,
            observation=stale,
            actor="stale-indexer",
        )
        self.assertEqual(result["status"], "paid")

        with self.store._pool.connection() as connection:
            row = connection.execute(
                """
                SELECT finality_status, confirmation_count
                FROM payment_events
                WHERE chain_event_key = %s
                """,
                (observation.chain_event_key,),
            ).fetchone()
        self.assertEqual(row["finality_status"], "final")
        self.assertEqual(row["confirmation_count"], 12)

    def test_idempotency_key_reuse_with_different_fingerprint_conflicts(self):
        bundle = self.make_bundle()
        self.store.ingest_bundle(
            bundle,
            actor="postgres-conflict",
            idempotency_key="same-key",
            request_sha256="b" * 64,
            ingestion_id="33333333-3333-4333-8333-333333333333",
        )
        with self.assertRaises(ConflictError):
            self.store.ingest_bundle(
                bundle,
                actor="postgres-conflict",
                idempotency_key="same-key",
                request_sha256="c" * 64,
                ingestion_id="44444444-4444-4444-8444-444444444444",
            )


if __name__ == "__main__":
    unittest.main()
