from pathlib import Path
import sqlite3
import unittest


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "workers" / "company-review" / "migrations"


class IdentityD1SchemaTests(unittest.TestCase):
    def setUp(self):
        self.connection = sqlite3.connect(":memory:")
        self.connection.execute("PRAGMA foreign_keys = ON")
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self.connection.executescript(path.read_text(encoding="utf-8"))

    def tearDown(self):
        self.connection.close()

    def test_identity_api_tables_and_indexes_exist(self):
        objects = {
            row[0] for row in self.connection.execute(
                "SELECT name FROM sqlite_master WHERE type IN ('table','index')"
            )
        }
        expected = {
            "verqivia_identities",
            "verqivia_identity_audit",
            "verqivia_evidence",
            "verqivia_procedures",
            "verqivia_verification_events",
            "verqivia_proofs",
            "verqivia_issuer_registry",
            "idx_verqivia_identity_audit",
            "idx_verqivia_events_subject",
            "idx_verqivia_proofs_identity",
        }
        self.assertTrue(expected.issubset(objects))

    def test_identity_ids_are_unique_and_events_reference_persisted_identities(self):
        identity_sql = """INSERT INTO verqivia_identities
            (nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at)
            VALUES (?,?,?,?,1,?,?)"""
        record = ('NTH-123456', '{}', '{}', '{}', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z')
        self.connection.execute(identity_sql, record)
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(identity_sql, record)
        event_sql = """INSERT INTO verqivia_verification_events
            (event_id,nothing_id,record_json,occurred_at,created_at) VALUES (?,?,?,?,?)"""
        self.connection.execute(event_sql, ('VER-123456', 'NTH-123456', '{}', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z'))
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(event_sql, ('VER-999999', 'NTH-999999', '{}', '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z'))

    def test_evidence_and_procedure_versions_are_immutable_primary_keys(self):
        self.connection.execute("""INSERT INTO verqivia_evidence
            (evidence_id,record_json,created_at) VALUES (?,?,?)""",
            ('EVD-123456', '{}', '2026-12-20T00:00:00Z'))
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute("""INSERT INTO verqivia_evidence
                (evidence_id,record_json,created_at) VALUES (?,?,?)""",
                ('EVD-123456', '{"changed":true}', '2026-12-21T00:00:00Z'))
        self.connection.execute("""INSERT INTO verqivia_procedures
            (procedure_id,version,record_json,created_at) VALUES (?,?,?,?)""",
            ('NOTHING-BASIC-SOURCE-CHECK', '0.1', '{}', '2026-12-20T00:00:00Z'))
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute("""INSERT INTO verqivia_procedures
                (procedure_id,version,record_json,created_at) VALUES (?,?,?,?)""",
                ('NOTHING-BASIC-SOURCE-CHECK', '0.1', '{"changed":true}', '2026-12-21T00:00:00Z'))


if __name__ == "__main__":
    unittest.main()
