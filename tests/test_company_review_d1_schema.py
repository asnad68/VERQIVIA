from pathlib import Path
import sqlite3
import unittest


MIGRATION = Path(__file__).resolve().parents[1] / "workers" / "company-review" / "migrations" / "0001_init.sql"


class CompanyReviewD1SchemaTests(unittest.TestCase):
    def test_initial_migration_creates_expected_tables_and_indexes(self):
        connection = sqlite3.connect(":memory:")
        try:
            connection.execute("PRAGMA foreign_keys = ON")
            connection.executescript(MIGRATION.read_text(encoding="utf-8"))
            objects = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type IN ('table','index')"
                )
            }
            self.assertIn("company_confirmation_requests", objects)
            self.assertIn("company_confirmation_events", objects)
            self.assertIn("idx_company_review_record", objects)
            self.assertIn("idx_company_review_status", objects)
            self.assertIn("idx_company_review_expiry", objects)
            self.assertIn("uq_company_review_active_invitation", objects)
            self.assertIn("idx_company_review_events", objects)
        finally:
            connection.close()

    def test_active_duplicate_invitation_is_rejected(self):
        connection = sqlite3.connect(":memory:")
        try:
            connection.executescript(MIGRATION.read_text(encoding="utf-8"))
            base = (
                "id1", "Example Org", "example.com", "reviewer@example.com", "NTH-1",
                "https://asnad68.github.io/VERQIVIA/verify.html", "[]", "claims-hash",
                "token-hash", "SENT", "2026-12-20T00:00:00Z",
                "2026-12-30T00:00:00Z", "2026-12-20T00:00:00Z",
            )
            sql = """INSERT INTO company_confirmation_requests
                (request_id,organization_name,organization_domain,recipient_email,record_id,record_url,
                 claims_json,claims_sha256,token_sha256,status,created_at,expires_at,updated_at)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)"""
            connection.execute(sql, base)
            duplicate = ("id2",) + base[1:]
            with self.assertRaises(sqlite3.IntegrityError):
                connection.execute(sql, duplicate)
        finally:
            connection.close()


if __name__ == "__main__":
    unittest.main()
