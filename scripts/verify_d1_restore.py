#!/usr/bin/env python3
"""Import and validate a Cloudflare D1 SQL export in isolated SQLite."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sqlite3
import sys
import tempfile
from pathlib import Path
from typing import Any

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
    "verqivia_claim_disputes",
    "verqivia_claim_dispute_events",
}

ROOT = Path(__file__).resolve().parents[1]
DEMO_PROOF_PATH = ROOT / "site" / "data" / "demo-proof.json"
SYNTHETIC_IDENTITY_ID = "NTH-000001"
PUBLIC_SOURCE_IDENTITY_ID = "NTH-000002"


class RestoreValidationError(Exception):
    pass


def load_expected_demo_proof() -> dict[str, Any]:
    """Load the canonical synthetic proof fixture instead of duplicating its ID."""
    try:
        proof = json.loads(DEMO_PROOF_PATH.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise RestoreValidationError(
            "The repository's canonical synthetic demo proof fixture is unavailable or invalid."
        ) from exc

    if (
        not isinstance(proof, dict)
        or not isinstance(proof.get("envelope_id"), str)
        or not re.fullmatch(r"CRD-\d{6}", proof["envelope_id"])
        or proof.get("version") != "0.1"
        or proof.get("resource_type") != "identity"
        or proof.get("resource_id") != SYNTHETIC_IDENTITY_ID
    ):
        raise RestoreValidationError(
            "The canonical demo proof fixture must identify one CRD proof for NTH-000001."
        )
    return proof


def verify_sql_dump(sql_path: Path) -> dict[str, Any]:
    sql_path = Path(sql_path)
    if not sql_path.is_file():
        raise RestoreValidationError("The SQL export file does not exist.")
    try:
        sql_text = sql_path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise RestoreValidationError("The SQL export is not readable UTF-8 text.") from exc
    if not sql_text.strip():
        raise RestoreValidationError("The SQL export is empty.")

    expected_demo_proof = load_expected_demo_proof()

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

            tables = sorted(
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                ).fetchall()
            )

            schema_objects = connection.execute(
                "SELECT type, name FROM sqlite_master "
                "WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' "
                "ORDER BY type, name"
            ).fetchall()
            schema_signature = "\n".join(
                f"{object_type}\t{object_name}" for object_type, object_name in schema_objects
            )
            schema_sha256 = hashlib.sha256(schema_signature.encode("utf-8")).hexdigest()
            missing = sorted(REQUIRED_TABLES - set(tables))
            if missing:
                raise RestoreValidationError(
                    "The restored database is missing required tables: " + ", ".join(missing)
                )

            identity_ids = {
                row[0]
                for row in connection.execute(
                    "SELECT nothing_id FROM verqivia_identities WHERE nothing_id IN (?, ?)",
                    (SYNTHETIC_IDENTITY_ID, PUBLIC_SOURCE_IDENTITY_ID),
                ).fetchall()
            }
            expected_identity_ids = {SYNTHETIC_IDENTITY_ID, PUBLIC_SOURCE_IDENTITY_ID}
            if identity_ids != expected_identity_ids:
                raise RestoreValidationError(
                    "The two canonical public demo identities are not both present after restore."
                )

            proof_rows = connection.execute(
                "SELECT nothing_id, record_json FROM verqivia_proofs WHERE envelope_id=?",
                (expected_demo_proof["envelope_id"],),
            ).fetchall()
            if len(proof_rows) != 1 or proof_rows[0][0] != SYNTHETIC_IDENTITY_ID:
                raise RestoreValidationError(
                    "The canonical synthetic demo proof is missing or linked to the wrong identity."
                )
            try:
                stored_demo_proof = json.loads(proof_rows[0][1])
            except (TypeError, json.JSONDecodeError) as exc:
                raise RestoreValidationError(
                    "The stored synthetic demo proof is not valid JSON."
                ) from exc
            if stored_demo_proof != expected_demo_proof:
                raise RestoreValidationError(
                    "The stored synthetic demo proof does not match the repository's canonical fixture."
                )

            spacex_proofs = connection.execute(
                "SELECT COUNT(*) FROM verqivia_proofs WHERE nothing_id=?",
                (PUBLIC_SOURCE_IDENTITY_ID,),
            ).fetchone()[0]
            if spacex_proofs != 0:
                raise RestoreValidationError(
                    "The public-source research record must not inherit a VERQIVIA-issued proof."
                )

            table_row_counts: dict[str, int] = {}
            for table in tables:
                # The table names came from SQLite metadata; quote them as identifiers.
                quoted_table = '"' + table.replace('"', '""') + '"'
                row = connection.execute(f"SELECT COUNT(*) FROM {quoted_table}").fetchone()
                table_row_counts[table] = int(row[0])

            return {
                "integrity": "ok",
                "schema_object_count": len(schema_objects),
                "schema_sha256": schema_sha256,
                "table_count": len(tables),
                "identity_count": table_row_counts["verqivia_identities"],
                "evidence_count": table_row_counts["verqivia_evidence"],
                "verification_event_count": table_row_counts["verqivia_verification_events"],
                "proof_count": table_row_counts["verqivia_proofs"],
                "demo_proof_id": expected_demo_proof["envelope_id"],
                "required_table_count": len(REQUIRED_TABLES),
                "total_row_count": sum(table_row_counts.values()),
                "table_row_counts": table_row_counts,
            }
        finally:
            connection.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Restore-check a Cloudflare D1 SQL export in temporary SQLite.")
    parser.add_argument("sql_file", type=Path)
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit machine-readable JSON including per-table row counts.",
    )
    args = parser.parse_args(argv)
    try:
        result = verify_sql_dump(args.sql_file)
        if args.json:
            print(json.dumps(result, sort_keys=True))
        else:
            print("VERQIVIA D1 RESTORE CHECK: OK")
            for key, value in result.items():
                print(f"{key}: {value}")
        return 0
    except (RestoreValidationError, OSError) as exc:
        print("VERQIVIA D1 RESTORE CHECK: FAILED — " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
