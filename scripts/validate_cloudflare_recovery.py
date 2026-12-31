#!/usr/bin/env python3
"""Validate decrypted VERQIVIA Cloudflare recovery metadata without applying it.

This is a recovery-input validation, not a remote Cloudflare restore. It fails closed
on unexpected top-level fields and secret-bearing field names, and only emits counts
in its report so DNS values and resource identifiers are not copied to CI summaries.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Any


class RecoveryValidationError(ValueError):
    """Raised when a recovery configuration is incomplete or unsafe to process."""


TOP_LEVEL_FIELDS = {
    "format",
    "captured_at",
    "zone",
    "dns_records",
    "worker_name",
    "active_worker_deployment",
    "active_worker_versions",
    "worker_routes",
    "security_note",
}
FORBIDDEN_KEY_NAMES = {
    "access_token",
    "api_token",
    "env",
    "environment_values",
    "jwt",
    "json",
    "key_base64",
    "key_jwk",
    "modules",
    "password",
    "private_key",
    "secret",
    "secret_value",
    "text",
    "token",
    "token_value",
    "value",
    "worker_source",
}


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise RecoveryValidationError(message)


def _check_forbidden_keys(value: Any, path: str = "$") -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            normalized = str(key).strip().lower().replace("-", "_")
            _require(
                normalized not in FORBIDDEN_KEY_NAMES,
                f"Disallowed secret-bearing field name at {path}.{key}",
            )
            _check_forbidden_keys(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _check_forbidden_keys(child, f"{path}[{index}]")


def validate_configuration(document: Any) -> dict[str, Any]:
    """Validate recovery metadata and return a sanitized count-only report."""
    _require(isinstance(document, dict), "Configuration root must be a JSON object.")
    _require(set(document) == TOP_LEVEL_FIELDS, "Unexpected or missing top-level configuration fields.")
    _check_forbidden_keys(document)

    _require(
        document.get("format") == "VERQIVIA-Cloudflare-Recovery-Config-v2",
        "Unsupported Cloudflare recovery configuration format.",
    )
    captured_at = document.get("captured_at")
    _require(isinstance(captured_at, str) and bool(captured_at), "Missing capture timestamp.")
    try:
        parsed_timestamp = datetime.fromisoformat(captured_at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise RecoveryValidationError("Capture timestamp is not valid ISO-8601.") from exc
    _require(parsed_timestamp.tzinfo is not None, "Capture timestamp must include a timezone.")

    zone = document.get("zone")
    _require(isinstance(zone, dict), "Zone metadata must be an object.")
    _require(
        zone.get("name") == "verqivia.ir" and isinstance(zone.get("id"), str) and bool(zone["id"]),
        "Zone metadata does not identify the expected verqivia.ir zone.",
    )

    dns_records = document.get("dns_records")
    _require(isinstance(dns_records, list) and len(dns_records) > 0, "DNS record inventory is empty or invalid.")
    for index, record in enumerate(dns_records):
        _require(isinstance(record, dict), f"DNS record {index} must be an object.")
        for key in ("type", "name", "content"):
            _require(
                isinstance(record.get(key), str) and bool(record[key]),
                f"DNS record {index} is missing a valid {key}.",
            )

    worker_name = document.get("worker_name")
    _require(worker_name == "verqivia-company-review", "Unexpected Worker name.")

    deployment = document.get("active_worker_deployment")
    _require(isinstance(deployment, dict), "Active Worker deployment metadata must be an object.")
    _require(
        isinstance(deployment.get("id"), str) and bool(deployment["id"]),
        "Active Worker deployment identifier is missing.",
    )
    deployment_versions = deployment.get("versions")
    _require(
        isinstance(deployment_versions, list) and len(deployment_versions) > 0,
        "Active deployment does not reference any versions.",
    )
    for index, item in enumerate(deployment_versions):
        _require(isinstance(item, dict), f"Deployment version reference {index} must be an object.")
        _require(
            isinstance(item.get("version_id"), str) and bool(item["version_id"]),
            f"Deployment version reference {index} has no version ID.",
        )
        percentage = item.get("percentage")
        _require(
            isinstance(percentage, (int, float)) and not isinstance(percentage, bool) and 0 <= percentage <= 100,
            f"Deployment version reference {index} has an invalid percentage.",
        )

    versions = document.get("active_worker_versions")
    _require(isinstance(versions, list) and len(versions) > 0, "Worker version metadata is empty or invalid.")
    version_ids: set[str] = set()
    binding_count = 0
    variable_name_count = 0
    for index, version in enumerate(versions):
        _require(isinstance(version, dict), f"Worker version {index} must be an object.")
        version_id = version.get("id")
        _require(isinstance(version_id, str) and bool(version_id), f"Worker version {index} has no ID.")
        _require(version_id not in version_ids, "Worker version metadata contains duplicate version IDs.")
        version_ids.add(version_id)
        _require(version.get("number") is not None, f"Worker version {index} has no version number.")
        bindings = version.get("binding_inventory")
        names = version.get("variable_names")
        _require(isinstance(bindings, list), f"Worker version {index} has no binding inventory.")
        _require(
            isinstance(names, list) and all(isinstance(name, str) and name for name in names),
            f"Worker version {index} has an invalid variable-name inventory.",
        )
        for binding_index, binding in enumerate(bindings):
            _require(isinstance(binding, dict), f"Binding {binding_index} in Worker version {index} must be an object.")
            _require(
                isinstance(binding.get("name"), str) and isinstance(binding.get("type"), str),
                f"Binding {binding_index} in Worker version {index} is missing its name or type.",
            )
        binding_count += len(bindings)
        variable_name_count += len(names)

    referenced_version_ids = {item["version_id"] for item in deployment_versions}
    _require(
        referenced_version_ids.issubset(version_ids),
        "The active deployment references a version missing from the version inventory.",
    )

    routes = document.get("worker_routes")
    _require(isinstance(routes, list), "Worker route inventory must be an array.")
    for index, route in enumerate(routes):
        _require(isinstance(route, dict), f"Worker route {index} must be an object.")
        _require(
            isinstance(route.get("pattern"), str) and bool(route["pattern"])
            and isinstance(route.get("script"), str) and bool(route["script"]),
            f"Worker route {index} is missing its pattern or script name.",
        )

    note = document.get("security_note")
    _require(
        isinstance(note, str) and "No API token" in note and "private key" in note,
        "Expected secret-exclusion note is missing.",
    )

    return {
        "status": "passed",
        "format": document["format"],
        "captured_at": captured_at,
        "zone_name": zone["name"],
        "dns_record_count": len(dns_records),
        "worker_name": worker_name,
        "deployment_version_reference_count": len(deployment_versions),
        "worker_version_count": len(versions),
        "binding_count": binding_count,
        "variable_name_count": variable_name_count,
        "worker_route_count": len(routes),
        "unexpected_secret_field_names_detected": False,
        "remote_cloudflare_resources_modified": False,
        "full_restore_proven": False,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("configuration", type=Path, help="Path to a locally decrypted configuration JSON file.")
    parser.add_argument("--report", type=Path, help="Optional path for a sanitized JSON report.")
    args = parser.parse_args()

    try:
        document = json.loads(args.configuration.read_text(encoding="utf-8"))
        report = validate_configuration(document)
    except (OSError, json.JSONDecodeError, RecoveryValidationError) as exc:
        print(f"Cloudflare recovery validation failed: {exc}", file=sys.stderr)
        return 2

    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(
        "Cloudflare recovery input validation passed: "
        f"{report['dns_record_count']} DNS records, "
        f"{report['worker_version_count']} Worker version(s), "
        f"{report['binding_count']} binding(s), "
        f"{report['worker_route_count']} route(s). "
        "No remote resources were changed; full restore is not proven."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
