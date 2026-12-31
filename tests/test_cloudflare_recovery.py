import unittest

from scripts.validate_cloudflare_recovery import (
    RecoveryValidationError,
    validate_configuration,
)


def sample_configuration():
    return {
        "format": "VERQIVIA-Cloudflare-Recovery-Config-v2",
        "captured_at": "2026-12-31T12:00:00Z",
        "zone": {
            "id": "synthetic-zone-id",
            "name": "verqivia.ir",
            "status": "active",
            "paused": False,
            "plan": None,
            "type": "full",
        },
        "dns_records": [
            {
                "type": "A",
                "name": "verqivia.ir",
                "content": "192.0.2.10",
                "proxied": True,
                "ttl": 1,
                "priority": None,
                "comment": None,
                "tags": [],
            }
        ],
        "worker_name": "verqivia-company-review",
        "active_worker_deployment": {
            "id": "synthetic-deployment-id",
            "created_on": "2026-12-31T11:55:00Z",
            "source": "api",
            "strategy": "percentage",
            "versions": [
                {
                    "version_id": "11111111-1111-4111-8111-111111111111",
                    "percentage": 100,
                }
            ],
        },
        "active_worker_versions": [
            {
                "id": "11111111-1111-4111-8111-111111111111",
                "number": 17,
                "created_on": "2026-12-31T11:50:00Z",
                "compatibility_date": "2026-12-19",
                "compatibility_flags": [],
                "limits": None,
                "usage_model": "standard",
                "source": "api",
                "migration_tag": None,
                "main_module": "index.mjs",
                "binding_inventory": [
                    {
                        "name": "DB",
                        "type": "d1",
                        "database_id": "synthetic-database-id",
                    }
                ],
                "variable_names": ["NOTHING_ALLOWED_ORIGIN"],
            }
        ],
        "worker_routes": [],
        "security_note": (
            "No API token, secret binding value, environment variable value, JWT, "
            "private key, or Worker source module is included."
        ),
    }


class CloudflareRecoveryValidationTests(unittest.TestCase):
    def test_accepts_synthetic_complete_configuration(self):
        report = validate_configuration(sample_configuration())
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["dns_record_count"], 1)
        self.assertEqual(report["worker_version_count"], 1)
        self.assertEqual(report["binding_count"], 1)
        self.assertFalse(report["remote_cloudflare_resources_modified"])
        self.assertFalse(report["full_restore_proven"])

    def test_rejects_wrong_zone(self):
        config = sample_configuration()
        config["zone"]["name"] = "attacker.example"
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)

    def test_rejects_missing_active_worker_version(self):
        config = sample_configuration()
        config["active_worker_versions"] = []
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)

    def test_rejects_deployment_reference_without_matching_version(self):
        config = sample_configuration()
        config["active_worker_deployment"]["versions"][0]["version_id"] = (
            "22222222-2222-4222-8222-222222222222"
        )
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)

    def test_rejects_secret_bearing_field_names(self):
        config = sample_configuration()
        config["active_worker_versions"][0]["binding_inventory"][0]["value"] = "synthetic-secret"
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)

    def test_rejects_unexpected_top_level_fields(self):
        config = sample_configuration()
        config["environment_values"] = {"EXAMPLE": "not allowed"}
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)

    def test_rejects_invalid_timestamp(self):
        config = sample_configuration()
        config["captured_at"] = "not-a-timestamp"
        with self.assertRaises(RecoveryValidationError):
            validate_configuration(config)


if __name__ == "__main__":
    unittest.main()
