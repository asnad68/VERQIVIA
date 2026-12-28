import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from scripts.verify_d1_restore import (
    REQUIRED_TABLES,
    RestoreValidationError,
    verify_sql_dump,
)


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "workers" / "company-review" / "migrations"
DEMO_PROOF = json.loads((ROOT / "site" / "data" / "demo-proof.json").read_text(encoding="utf-8"))


class D1RestoreValidationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.sql_dump = self.root / "d1-export.sql"
        self._create_test_dump()

    def tearDown(self):
        self.temp_dir.cleanup()

    def _write_dump_from_connection(self, connection):
        dump = "\n".join(connection.iterdump())
        self.sql_dump.write_text(dump, encoding="utf-8")

    def _create_test_dump(self):
        with sqlite3.connect(":memory:") as connection:
            connection.execute("PRAGMA foreign_keys=ON")
            for migration in sorted(MIGRATIONS.glob("*.sql")):
                connection.executescript(migration.read_text(encoding="utf-8"))
            for identity_id in ("NTH-000001", "NTH-000002"):
                connection.execute(
                    "INSERT INTO verqivia_identities(nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at) VALUES(?,?, '{}','{}',1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')",
                    (identity_id, "{}"),
                )
            connection.execute(
                "INSERT INTO verqivia_proofs(envelope_id,nothing_id,record_json,created_at) VALUES(?,?,?,'2026-01-01T00:00:00Z')",
                (
                    DEMO_PROOF["envelope_id"],
                    DEMO_PROOF["resource_id"],
                    json.dumps(DEMO_PROOF, separators=(",", ":"), sort_keys=True),
                ),
            )
            connection.commit()
            self._write_dump_from_connection(connection)

    def test_restored_sql_is_integral_and_contains_current_schema_and_demo_records(self):
        result = verify_sql_dump(self.sql_dump)
        self.assertEqual(result["integrity"], "ok")
        self.assertGreaterEqual(result["table_count"], len(REQUIRED_TABLES))
        self.assertEqual(result["required_table_count"], len(REQUIRED_TABLES))
        self.assertEqual(result["identity_count"], 2)
        self.assertEqual(result["proof_count"], 1)
        self.assertEqual(result["demo_proof_id"], DEMO_PROOF["envelope_id"])
        self.assertEqual(result["table_row_counts"]["verqivia_identities"], 2)
        self.assertEqual(result["table_row_counts"]["verqivia_proofs"], 1)
        self.assertEqual(result["total_row_count"], 3)
        self.assertEqual(result["total_row_count"], sum(result["table_row_counts"].values()))

    def test_missing_canonical_demo_record_is_rejected(self):
        with sqlite3.connect(":memory:") as connection:
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute("DELETE FROM verqivia_identities WHERE nothing_id='NTH-000002'")
            connection.commit()
            self._write_dump_from_connection(connection)
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)

    def test_stale_demo_proof_identifier_is_rejected(self):
        with sqlite3.connect(":memory:") as connection:
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute(
                "UPDATE verqivia_proofs SET envelope_id='CRD-000001' WHERE envelope_id=?",
                (DEMO_PROOF["envelope_id"],),
            )
            connection.commit()
            self._write_dump_from_connection(connection)
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)

    def test_demo_proof_must_match_repository_fixture(self):
        with sqlite3.connect(":memory:") as connection:
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute(
                "UPDATE verqivia_proofs SET record_json='{}' WHERE envelope_id=?",
                (DEMO_PROOF["envelope_id"],),
            )
            connection.commit()
            self._write_dump_from_connection(connection)
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)

    def test_public_source_research_must_not_have_issued_proof(self):
        with sqlite3.connect(":memory:") as connection:
            connection.execute("PRAGMA foreign_keys=OFF")
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute(
                "INSERT INTO verqivia_proofs(envelope_id,nothing_id,record_json,created_at) VALUES('CRD-999999','NTH-000002','{}','2026-01-01T00:00:00Z')"
            )
            connection.commit()
            self._write_dump_from_connection(connection)
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)

    def test_broken_foreign_key_is_rejected(self):
        with sqlite3.connect(":memory:") as connection:
            connection.execute("PRAGMA foreign_keys=OFF")
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute(
                "INSERT INTO verqivia_proofs(envelope_id,nothing_id,record_json,created_at) VALUES('CRD-999999','NTH-999999','{}','2026-01-01T00:00:00Z')"
            )
            connection.commit()
            self._write_dump_from_connection(connection)
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)


if __name__ == "__main__":
    unittest.main()
