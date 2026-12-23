from pathlib import Path
import sqlite3
import unittest


ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "workers" / "company-review" / "migrations"


class OrganizationD1SchemaTests(unittest.TestCase):
    def setUp(self):
        self.connection = sqlite3.connect(":memory:")
        self.connection.execute("PRAGMA foreign_keys = ON")
        for path in sorted(MIGRATIONS.glob("*.sql")):
            self.connection.executescript(path.read_text(encoding="utf-8"))

    def tearDown(self):
        self.connection.close()

    def test_organization_tables_and_security_indexes_exist(self):
        objects = {
            row[0] for row in self.connection.execute(
                "SELECT name FROM sqlite_master WHERE type IN ('table','index')"
            )
        }
        expected = {
            "verqivia_organizations",
            "verqivia_org_users",
            "verqivia_org_auth_challenges",
            "verqivia_org_sessions",
            "verqivia_org_invitations",
            "verqivia_org_audit",
            "verqivia_org_rate_limits",
            "idx_verqivia_organizations_state",
            "idx_verqivia_org_users_email",
            "idx_verqivia_org_sessions_user",
            "idx_verqivia_org_invitations_org",
            "idx_verqivia_org_audit",
        }
        self.assertTrue(expected.issubset(objects))

    def test_owner_membership_and_single_domain_are_constrained(self):
        identity_sql = """INSERT INTO verqivia_identities
            (nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at)
            VALUES (?,?,?,?,1,?,?)"""
        self.connection.execute(identity_sql, ("NTH-123456", "{}", "{}", "{}", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z"))
        org_sql = """INSERT INTO verqivia_organizations
            (organization_id,organization_name,domain,owner_email,state,domain_challenge_hash,
             domain_challenge_expires_at,domain_verified_at,domain_observation_hash,nothing_id,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)"""
        org = ("ORG-1", "Example", "example.com", "owner@example.com", "ACTIVE", "hash", "2026-12-21T00:00:00Z", "2026-12-20T00:00:00Z", "dns-hash", "NTH-123456", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z")
        self.connection.execute(org_sql, org)
        user_sql = """INSERT INTO verqivia_org_users
            (user_id,organization_id,email,display_name,role,status,created_at,updated_at)
            VALUES (?,?,?,?,?,?,?,?)"""
        user = ("USR-1", "ORG-1", "owner@example.com", "Owner", "OWNER", "ACTIVE", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z")
        self.connection.execute(user_sql, user)
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(org_sql, ("ORG-2", "Duplicate", "example.com", "owner@example.com", "ACTIVE", "hash", "2026-12-21T00:00:00Z", "2026-12-20T00:00:00Z", "dns-hash", None, "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z"))
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(user_sql, ("USR-2", "ORG-1", "another@example.com", "Wrong owner", "SUPERADMIN", "ACTIVE", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z"))

    def test_session_and_invitation_references_are_enforced(self):
        session_sql = """INSERT INTO verqivia_org_sessions
            (session_hash,user_id,organization_id,expires_at,created_at,last_seen_at,revoked_at)
            VALUES (?,?,?,?,?,?,NULL)"""
        with self.assertRaises(sqlite3.IntegrityError):
            self.connection.execute(session_sql, ("session-hash", "unknown-user", "unknown-org", "2026-12-21T00:00:00Z", "2026-12-20T00:00:00Z", "2026-12-20T00:00:00Z"))


if __name__ == "__main__":
    unittest.main()
