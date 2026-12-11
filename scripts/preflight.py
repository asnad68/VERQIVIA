#!/usr/bin/env python3
"""NOTHING repository preflight.

This command is intentionally read-only. It validates the repository's public
protocol fixtures and cryptographic demo before a release/deployment job can
publish them.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from jsonschema import Draft202012Validator, FormatChecker

from src.nothing_proof import ProofError, verify_envelope
from src.nothing_protocol import resolve_claim_relationships, validate_procedure_registry
from src.nothing_verify import (
    ValidationError,
    validate_evidence,
    validate_identity,
    validate_verification_event,
)

ROOT = Path(__file__).resolve().parents[1]


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def check_schema(path: Path) -> None:
    Draft202012Validator.check_schema(read_json(path))


def assert_schema_valid(schema_path: Path, instance_path: Path) -> None:
    schema = read_json(schema_path)
    instance = read_json(instance_path)
    errors = list(
        Draft202012Validator(schema, format_checker=FormatChecker()).iter_errors(instance)
    )
    if errors:
        details = "; ".join(error.message for error in errors[:5])
        raise AssertionError(f"{instance_path}: schema validation failed: {details}")


def main() -> int:
    schema_paths = [
        ROOT / "schema/identity.schema.json",
        ROOT / "schema/evidence.schema.json",
        ROOT / "schema/verification-event.schema.json",
        ROOT / "schema/procedure.schema.json",
        ROOT / "schema/procedure-registry.schema.json",
        ROOT / "schema/proof.schema.json",
        ROOT / "schema/issuer-registry.schema.json",
        ROOT / "schema/portable-verification-profile.schema.json",
        ROOT / "schema/registration-draft.schema.json",
    ]
    for path in schema_paths:
        check_schema(path)

    identity = read_json(ROOT / "examples/NTH-000001.json")
    evidence = read_json(ROOT / "examples/EVD-000001.json")
    event = read_json(ROOT / "examples/VER-000001.json")
    registry = read_json(ROOT / "procedures/registry.json")
    proof = read_json(ROOT / "examples/CRD-000001.json")
    issuer_registry = read_json(ROOT / "trust/issuer-registry.json")
    pilot = read_json(ROOT / "pilot/controlled-dataset.json")

    validate_identity(identity)
    validate_evidence(evidence)
    validate_verification_event(event)
    validate_procedure_registry(registry)

    resolve_claim_relationships(identity, [evidence], [event], registry)

    if pilot.get("synthetic") is not True:
        raise AssertionError("pilot/controlled-dataset.json must be explicitly synthetic")
    for pilot_identity in pilot.get("identities", []):
        validate_identity(pilot_identity)
    for pilot_evidence in pilot.get("evidence", []):
        validate_evidence(pilot_evidence)
    for pilot_event in pilot.get("verification_events", []):
        validate_verification_event(pilot_event)
    resolve_claim_relationships(
        pilot["identities"][0],
        pilot.get("evidence", []),
        pilot.get("verification_events", []),
        registry,
    )

    proof_result = verify_envelope(
        proof,
        identity,
        issuer_registry,
        at_time=proof["proof"]["created"],
    )
    if not proof_result["valid"]:
        raise AssertionError(f"cryptographic proof verification failed: {proof_result['reason']}")

    public_bundle = read_json(ROOT / "site/data/demo-bundle.json")
    public_identity = public_bundle["identities"][0]
    public_proof = read_json(ROOT / "site/data/demo-proof.json")
    public_registry = read_json(ROOT / "site/data/demo-issuer-registry.json")
    public_current_registry = read_json(ROOT / "site/.well-known/verqivia-keys.json")
    public_legacy_registry = read_json(ROOT / "site/.well-known/nothing-keys.json")
    if public_proof["resource_id"] != public_identity["nothing_id"]:
        raise AssertionError("public demo proof points to a different identity")
    public_proof_result = verify_envelope(
        public_proof,
        public_identity,
        public_registry,
        at_time=public_proof["proof"]["created"],
    )
    if not public_proof_result["valid"]:
        raise AssertionError(
            f"public demo cryptographic proof verification failed: {public_proof_result['reason']}"
        )

    api_registry_proof_result = verify_envelope(
        public_proof,
        public_identity,
        issuer_registry,
        at_time=public_proof["proof"]["created"],
    )
    if not api_registry_proof_result["valid"]:
        raise AssertionError(
            "public VERQIVIA demo proof is not trusted by the API issuer registry: "
            f"{api_registry_proof_result['reason']}"
        )

    enrollment_dockerfile = (ROOT / "Dockerfile.enrollment").read_text(encoding="utf-8")
    enrollment_gateway = (ROOT / "src/nothing_enrollment_gateway.py").read_text(encoding="utf-8")
    if "PORT = int(os.getenv(\"PORT\") or os.getenv(\"NOTHING_ENROLLMENT_API_PORT\", \"8090\"))" not in enrollment_gateway:
        raise AssertionError("enrollment gateway must prefer Render's PORT with a local fallback")
    for required_port_setting in ("PORT=10000", "EXPOSE 10000", "127.0.0.1:10000/readyz"):
        if required_port_setting not in enrollment_dockerfile:
            raise AssertionError(f"enrollment Dockerfile is missing Render port setting: {required_port_setting}")
    render_blueprint_text = (ROOT / "render.yaml").read_text(encoding="utf-8")
    if "NOTHING_ENROLLMENT_API_PORT" in render_blueprint_text:
        raise AssertionError("free Render Blueprint must not override the platform-managed PORT")

    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    for required_path in ("COPY trust ./trust", "COPY site/data ./site/data"):
        if required_path not in dockerfile:
            raise AssertionError(f"Docker image is missing required runtime data: {required_path}")
    dockerignore = (ROOT / ".dockerignore").read_text(encoding="utf-8")
    for required_exception in ("!site/", "!site/data/", "!site/data/*.json"):
        if required_exception not in dockerignore:
            raise AssertionError(f"Docker ignore rules exclude required synthetic fixtures: {required_exception}")
    render_text = (ROOT / "render.yaml").read_text(encoding="utf-8")
    if "dockerfilePath: ./Dockerfile.enrollment" in render_text:
        # Render Free web services do not support pre-deploy commands. The
        # enrollment-only pilot therefore runs schema migrations explicitly
        # through a protected, manually dispatched GitHub Actions workflow.
        migration_workflow_path = ROOT / ".github/workflows/migrate-supabase.yml"
        if not migration_workflow_path.is_file():
            raise AssertionError("enrollment gateway deployment requires a manual PostgreSQL migration workflow")
        migration_workflow = migration_workflow_path.read_text(encoding="utf-8")
        if (
            "workflow_dispatch:" not in migration_workflow
            or "python scripts/migrate_postgres.py" not in migration_workflow
        ):
            raise AssertionError("manual migration workflow must run scripts/migrate_postgres.py")
        if "preDeployCommand:" in render_text:
            raise AssertionError("Render Free Blueprint must not define an unsupported pre-deploy command")
    elif "dockerfilePath: ./Dockerfile" in render_text:
        if "python scripts/migrate_postgres.py && python scripts/seed_synthetic_demo.py" not in render_text:
            raise AssertionError("core API deployment must migrate and seed the synthetic demo fixture")
    else:
        raise AssertionError("Render Blueprint must identify a supported VERQIVIA Dockerfile")
    if public_current_registry != public_registry:
        raise AssertionError(
            "site/.well-known/verqivia-keys.json diverges from site/data/demo-issuer-registry.json"
        )
    if public_legacy_registry != issuer_registry:
        raise AssertionError(
            "site/.well-known/nothing-keys.json diverges from trust/issuer-registry.json"
        )

    assert_schema_valid(
        ROOT / "schema/proof.schema.json",
        ROOT / "examples/CRD-000001.json",
    )
    assert_schema_valid(
        ROOT / "schema/proof.schema.json",
        ROOT / "site/data/demo-proof.json",
    )
    assert_schema_valid(
        ROOT / "schema/issuer-registry.schema.json",
        ROOT / "trust/issuer-registry.json",
    )
    assert_schema_valid(
        ROOT / "schema/issuer-registry.schema.json",
        ROOT / "site/data/demo-issuer-registry.json",
    )

    profile_example = read_json(ROOT / "api/examples/get-profile-200.json")
    Draft202012Validator(
        read_json(ROOT / "schema/portable-verification-profile.schema.json"),
        format_checker=FormatChecker(),
    ).validate(profile_example["data"])

    registration_example = {
        "name": "Preflight Example",
        "type": "business",
        "website": "https://example.com",
        "domains": ["example.com"],
        "channels": ["https://example.com/contact"],
        "description": "Synthetic preflight registration draft.",
    }
    Draft202012Validator(
        read_json(ROOT / "schema/registration-draft.schema.json"),
        format_checker=FormatChecker(),
    ).validate(registration_example)


    print("VERQIVIA PREFLIGHT: OK")
    print("Validated: schemas, protocol fixtures, pilot lifecycle, relationship graph, cryptographic proof, public demo parity")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (AssertionError, ProofError, ValidationError, json.JSONDecodeError, OSError) as exc:
        print(f"VERQIVIA PREFLIGHT: FAILED — {exc}")
        raise SystemExit(1)
