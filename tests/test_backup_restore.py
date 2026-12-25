import sqlite3
import tempfile
import unittest
from pathlib import Path

from scripts.verify_d1_restore import RestoreValidationError, verify_sql_dump


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "workers" / "company-review" / "migrations"


class D1RestoreValidationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.sql_dump = self.root / "d1-export.sql"
        self._create_test_dump()

    def tearDown(self):
        self.temp_dir.cleanup()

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
                "INSERT INTO verqivia_proofs(envelope_id,nothing_id,record_json,created_at) VALUES('CRD-000001','NTH-000001','{}','2026-01-01T00:00:00Z')"
            )
            connection.commit()
            dump = "\n".join(connection.iterdump())
        self.sql_dump.write_text(dump, encoding="utf-8")

    def test_restored_sql_is_integral_and_contains_expected_core_records(self):
        result = verify_sql_dump(self.sql_dump)
        self.assertEqual(result["integrity"], "ok")
        self.assertGreaterEqual(result["table_count"], 16)
        self.assertEqual(result["identity_count"], 2)
        self.assertEqual(result["proof_count"], 1)

    def test_missing_canonical_demo_record_is_rejected(self):
        with sqlite3.connect(":memory:") as connection:
            connection.executescript(self.sql_dump.read_text(encoding="utf-8"))
            connection.execute("DELETE FROM verqivia_identities WHERE nothing_id='NTH-000002'")
            connection.commit()
            dump = "\n".join(connection.iterdump())
        self.sql_dump.write_text(dump, encoding="utf-8")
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
            dump = "\n".join(connection.iterdump())
        self.sql_dump.write_text(dump, encoding="utf-8")
        with self.assertRaises(RestoreValidationError):
            verify_sql_dump(self.sql_dump)


if __name__ == "__main__":
    unittest.main()
