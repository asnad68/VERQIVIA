from pathlib import Path
import sqlite3
import unittest


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "workers" / "company-review" / "migrations"


class ClaimDisputeSchemaTests(unittest.TestCase):
    def setUp(self):
        self.connection = sqlite3.connect(":memory:")
        self.connection.execute("PRAGMA foreign_keys = ON")
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            self.connection.executescript(migration.read_text(encoding="utf-8"))

        now = "2026-12-27T00:00:00Z"
        self.connection.execute(
            """INSERT INTO verqivia_identities
            (nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at)
            VALUES(?,?,?,?,1,?,?)""",
            ("NTH-123456", '{"claims":[]}', "{}", "{}", now, now),
        )
        self.connection.execute(
            """INSERT INTO verqivia_organizations
            (organization_id,organization_name,domain,owner_email,state,domain_challenge_hash,
             domain_challenge_expires_at,domain_verified_at,domain_observation_hash,nothing_id,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
            ("ORG-123", "Example Org", "example.com", "owner@example.com", "ACTIVE",
             "challenge", "2026-12-28T00:00:00Z", now, "observation", "NTH-123456", now, now),
        )
        self.connection.execute(
            """INSERT INTO verqivia_org_users
            (user_id,organization_id,email,display_name,role,status,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?)""",
            ("USR-123", "ORG-123", "owner@example.com", "Owner", "OWNER", "ACTIVE", now, now),
        )

    def tearDown(self):
        self.connection.close()

    def insert_dispute(self, dispute_id="DSP-123"):
        now = "2026-12-27T00:00:00Z"
        self.connection.execute(
            """INSERT INTO verqivia_claim_disputes
            (dispute_id,organization_id,submitted_by_user_id,nothing_id,claim_id,
             claim_statement_snapshot,claim_status_snapshot,identity_revision_snapshot,
             category,description,proposed_correction,evidence_urls_json,status,submitted_at,updated_at,resolved_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'OPEN',?,?,NULL)""",
            (dispute_id, "ORG-123", "USR-123", "NTH-123456", "CLM-123456",
             "The listed statement is incorrect.", "SOURCE-VERIFIED", 1,
             "FACTUAL_ERROR", "The public claim appears to contain a factual error requiring review.",
             "A proposed replacement statement.", '["https://example.com/source"]', now, now),
        )

    def test_claim_dispute_tables_and_indexes_exist(self):
        objects = {
            row[0] for row in self.connection.execute(
                "SELECT name FROM sqlite_master WHERE type IN ('table','index','trigger')"
            )
        }
        expected = {
            "verqivia_claim_disputes",
            "verqivia_claim_dispute_events",
            "idx_verqivia_claim_disputes_org",
            "idx_verqivia_claim_disputes_subject",
            "idx_verqivia_claim_disputes_status",
            "idx_verqivia_claim_dispute_events_case",
            "trg_verqivia_claim_dispute_events_no_update",
            "trg_verqivia_claim_dispute_events_no_delete",
        }
        self.assertTrue(expected.issubset(objects))

    def test_dispute_requires_valid_category_and_status(self):
        self.insert_dispute()
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(
                """INSERT INTO verqivia_claim_disputes
                (dispute_id,organization_id,submitted_by_user_id,nothing_id,claim_id,
                 claim_statement_snapshot,claim_status_snapshot,identity_revision_snapshot,
                 category,description,evidence_urls_json,status,submitted_at,updated_at)
                VALUES('DSP-124','ORG-123','USR-123','NTH-123456','CLM-123456',
                'Claim','SELF-CLAIMED',1,'MADE_UP','A sufficiently long description for validation.',
                '[]','OPEN','2026-12-27T00:00:00Z','2026-12-27T00:00:00Z')"""
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(
                "UPDATE verqivia_claim_disputes SET status='MAGIC' WHERE dispute_id='DSP-123'"
            )

    def test_case_events_are_append_only(self):
        self.insert_dispute()
        self.connection.execute(
            """INSERT INTO verqivia_claim_dispute_events
            (event_id,dispute_id,organization_id,actor_type,actor_user_id,event_type,payload_json,occurred_at)
            VALUES(?,?,?,?,?,?,?,?)""",
            ("EVT-123", "DSP-123", "ORG-123", "ORG_USER", "USR-123",
             "SUBMITTED", '{"description":"initial"}', "2026-12-27T00:00:00Z"),
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(
                "UPDATE verqivia_claim_dispute_events SET payload_json='{}' WHERE event_id='EVT-123'"
            )
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(
                "DELETE FROM verqivia_claim_dispute_events WHERE event_id='EVT-123'"
            )

    def test_dispute_foreign_keys_prevent_unlinked_orphan_cases(self):
        now = "2026-12-27T00:00:00Z"
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(
                """INSERT INTO verqivia_claim_disputes
                (dispute_id,organization_id,submitted_by_user_id,nothing_id,claim_id,
                 claim_statement_snapshot,claim_status_snapshot,identity_revision_snapshot,
                 category,description,evidence_urls_json,status,submitted_at,updated_at)
                VALUES('DSP-999','MISSING-ORG','USR-123','NTH-123456','CLM-123456',
                'Claim','SELF-CLAIMED',1,'OTHER','A sufficiently long description for validation.',
                '[]','OPEN',?,?)""",
                (now, now),
            )


if __name__ == "__main__":
    unittest.main()
