#!/usr/bin/env python3
"""Import and validate a Cloudflare D1 SQL export in an isolated SQLite database."""
from __future__ import annotations

import argparse
import sqlite3
import sys
import tempfile
from pathlib import Path

REQUIRED_TABLES = {
    "company_confirmation_requests",
    "company_confirmation_events",
    "verqivia_identities",
    "verqivia_identity_audit",
    "verqivia_evidence",
    "verqivia_procedures",
    "verqivia_verification_events",
    "verqivia_proofs",
    "verqivia_issuer_registry",
    "verqivia_organizations",
    "verqivia_org_users",
    "verqivia_org_auth_challenges",
    "verqivia_org_sessions",
    "verqivia_org_invitations",
    "verqivia_org_audit",
    "verqivia_org_rate_limits",
}


class RestoreValidationError(Exception):
    pass


def verify_sql_dump(sql_path: Path) -> dict[str, int | str]:
    sql_path = Path(sql_path)
    if not sql_path.is_file():
        raise RestoreValidationError("The SQL export file does not exist.")
    try:
        sql_text = sql_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise RestoreValidationError("The SQL export is not readable UTF-8 text.") from exc
    if not sql_text.strip():
        raise RestoreValidationError("The SQL export is empty.")

    with tempfile.TemporaryDirectory(prefix="verqivia-d1-restore-check-") as directory:
        database_path = Path(directory) / "restored.sqlite"
        connection = sqlite3.connect(database_path)
        try:
            connection.execute("PRAGMA foreign_keys=OFF")
            try:
                connection.executescript(sql_text)
            except sqlite3.DatabaseError as exc:
                raise RestoreValidationError("The SQL export could not be imported into SQLite.") from exc

            connection.execute("PRAGMA foreign_keys=ON")
            integrity = connection.execute("PRAGMA integrity_check").fetchone()
            if not integrity or integrity[0] != "ok":
                raise RestoreValidationError("SQLite integrity_check did not return ok.")
            violations = connection.execute("PRAGMA foreign_key_check").fetchmany(20)
            if violations:
                raise RestoreValidationError("The restored database contains foreign-key violations.")

            tables = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                ).fetchall()
            }
            missing = sorted(REQUIRED_TABLES - tables)
            if missing:
                raise RestoreValidationError(
                    "The restored database is missing required tables: " + ", ".join(missing)
                )

            identity_ids = {
                row[0]
                for row in connection.execute(
                    "SELECT nothing_id FROM verqivia_identities WHERE nothing_id IN ('NTH-000001','NTH-000002')"
                ).fetchall()
            }
            if identity_ids != {"NTH-000001", "NTH-000002"}:
                raise RestoreValidationError(
                    "The two canonical public demo identities are not both present after restore."
                )

            synthetic_proof = connection.execute(
                "SELECT COUNT(*) FROM verqivia_proofs WHERE envelope_id='CRD-000001' AND nothing_id='NTH-000001'"
            ).fetchone()[0]
            if synthetic_proof != 1:
                raise RestoreValidationError(
                    "The signed synthetic demo proof CRD-000001 is missing or mislinked."
                )

            spacex_proofs = connection.execute(
                "SELECT COUNT(*) FROM verqivia_proofs WHERE nothing_id='NTH-000002'"
            ).fetchone()[0]
            if spacex_proofs != 0:
                raise RestoreValidationError(
                    "The public-source research record must not inherit a VERQIVIA-issued proof."
                )

            return {
                "integrity": "ok",
                "table_count": len(tables),
                "identity_count": connection.execute(
                    "SELECT COUNT(*) FROM verqivia_identities"
                ).fetchone()[0],
                "evidence_count": connection.execute(
                    "SELECT COUNT(*) FROM verqivia_evidence"
                ).fetchone()[0],
                "verification_event_count": connection.execute(
                    "SELECT COUNT(*) FROM verqivia_verification_events"
                ).fetchone()[0],
                "proof_count": connection.execute(
                    "SELECT COUNT(*) FROM verqivia_proofs"
                ).fetchone()[0],
            }
        finally:
            connection.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Restore-check a Cloudflare D1 SQL export in temporary SQLite.")
    parser.add_argument("sql_file", type=Path)
    args = parser.parse_args(argv)
    try:
        result = verify_sql_dump(args.sql_file)
        print("VERQIVIA D1 RESTORE CHECK: OK")
        for key, value in result.items():
            print(f"{key}: {value}")
        return 0
    except (RestoreValidationError, OSError) as exc:
        print("VERQIVIA D1 RESTORE CHECK: FAILED — " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
