"""Experimental, standalone ML-DSA-65 proof profile for VERQIVIA.

This module is a research prototype for a new, explicit post-quantum proof
profile. It is not wired into the production API, issuer registry, or browser
Verify Web. Do not treat generated envelopes as production credentials.

The profile intentionally uses the existing restricted canonical JSON function
and SHA-256 resource digest while using NIST FIPS 204 ML-DSA-65 for signatures.
"""
from __future__ import annotations

import base64
import binascii
import re
from datetime import datetime, timezone
from typing import Any, Mapping

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.mldsa import (
    MLDSA65PrivateKey,
    MLDSA65PublicKey,
)

from src.nothing_proof import ProofError, canonical_bytes, sha256_hex

PQC_PROFILE = "VERQIVIA-PQ-PROOF-EXPERIMENTAL"
PQC_PROFILE_VERSION = "0.1-experimental"
PQC_PROOF_TYPE = "ML-DSA-65"
PQC_CONTEXT_TEXT = "VERQIVIA-PQ-PROOF-EXPERIMENTAL-0.1"
PQC_CONTEXT = PQC_CONTEXT_TEXT.encode("ascii")

PQC_ENVELOPE_ID_RE = re.compile(r"^PQC-[0-9]{6}$")
ISSUER_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$")
KEY_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
B64URL_RE = re.compile(r"^[A-Za-z0-9_-]+$")
HEX64_RE = re.compile(r"^[0-9a-f]{64}$")
DATETIME_RE = re.compile(
    r"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:"
    r"[0-9]{2}:[0-9]{2}(?::[0-9]{2})?(?:\.[0-9]+)?"
    r"(?:Z|z|[+-](?:0[0-9]|1[0-9]|2[0-3]):[0-5][0-9])$"
)

# FIPS 204 ML-DSA-65 encoded public key and signature sizes.
MLDSA65_PUBLIC_KEY_BYTES = 1952
MLDSA65_SIGNATURE_BYTES = 3309
MLDSA65_SEED_BYTES = 32

RESOURCE_ID_FIELDS = {
    "identity": ("nothing_id", re.compile(r"^NTH-[0-9]{6}$")),
    "evidence": ("evidence_id", re.compile(r"^EVD-[0-9]{6}$")),
    "verification_event": ("event_id", re.compile(r"^VER-[0-9]{6}$")),
}

ENVELOPE_FIELDS = {
    "profile", "envelope_id", "version", "resource_type", "resource_id",
    "resource_hash", "issuer", "proof",
}
ISSUER_FIELDS = {"issuer_id", "key_id"}
PROOF_FIELDS = {"type", "created", "proof_purpose", "context", "signature"}


def _encode_b64url(value: bytes) -> str:
    """Encode bytes as canonical unpadded base64url."""
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _decode_b64url(value: Any, field: str, expected_length: int | None = None) -> bytes:
    if not isinstance(value, str) or not B64URL_RE.fullmatch(value):
        raise ProofError(f"{field} must be unpadded base64url")
    try:
        decoded = base64.urlsafe_b64decode(value + ("=" * (-len(value) % 4)))
    except (ValueError, binascii.Error) as exc:
        raise ProofError(f"{field} is not valid base64url") from exc
    if _encode_b64url(decoded) != value:
        raise ProofError(f"{field} is not canonical base64url")
    if expected_length is not None and len(decoded) != expected_length:
        raise ProofError(f"{field} must decode to exactly {expected_length} bytes")
    return decoded


def _parse_datetime(value: Any, field: str) -> datetime:
    if not isinstance(value, str) or not DATETIME_RE.fullmatch(value):
        raise ProofError(f"{field} must be an ISO-8601 date-time with timezone")
    normalized = value[:-1] + "+00:00" if value.endswith(("Z", "z")) else value
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise ProofError(f"{field} is not a valid date-time") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ProofError(f"{field} must include a timezone")
    return parsed


def _validate_resource_reference(
    resource: Mapping[str, Any],
    resource_type: str,
    resource_id: str,
) -> None:
    if not isinstance(resource, Mapping):
        raise ProofError("resource must be an object")
    if not isinstance(resource_type, str) or resource_type not in RESOURCE_ID_FIELDS:
        raise ProofError("unsupported resource_type")
    field, pattern = RESOURCE_ID_FIELDS[resource_type]
    if not isinstance(resource_id, str) or not pattern.fullmatch(resource_id):
        raise ProofError("resource_id does not match resource_type")
    if resource.get(field) != resource_id:
        raise ProofError(f"resource.{field} must match resource_id")


def generate_mldsa65_keypair() -> tuple[str, str]:
    """Return a temporary/exportable seed and raw public key as base64url.

    The caller is responsible for secure custody of the private seed. This
    helper does not persist keys. Do not use this test-oriented export helper
    as a production key-management procedure.
    """
    private_key = MLDSA65PrivateKey.generate()
    private_seed = private_key.private_bytes_raw()
    public_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    if len(private_seed) != MLDSA65_SEED_BYTES:
        raise ProofError("ML-DSA-65 backend returned an unexpected private seed length")
    if len(public_bytes) != MLDSA65_PUBLIC_KEY_BYTES:
        raise ProofError("ML-DSA-65 backend returned an unexpected public key length")
    return _encode_b64url(private_seed), _encode_b64url(public_bytes)


def _signing_document(envelope: Mapping[str, Any]) -> dict[str, Any]:
    proof = envelope["proof"]
    return {
        "profile": envelope["profile"],
        "envelope_id": envelope["envelope_id"],
        "version": envelope["version"],
        "resource_type": envelope["resource_type"],
        "resource_id": envelope["resource_id"],
        "resource_hash": envelope["resource_hash"],
        "issuer": dict(envelope["issuer"]),
        "proof": {
            "type": proof["type"],
            "created": proof["created"],
            "proof_purpose": proof["proof_purpose"],
            "context": proof["context"],
        },
    }


def _validate_envelope(envelope: Mapping[str, Any]) -> None:
    if not isinstance(envelope, Mapping):
        raise ProofError("PQC envelope must be an object")
    if set(envelope) != ENVELOPE_FIELDS:
        raise ProofError("PQC envelope has missing or unsupported fields")
    if envelope["profile"] != PQC_PROFILE:
        raise ProofError("unsupported PQC proof profile")
    if envelope["version"] != PQC_PROFILE_VERSION:
        raise ProofError("unsupported PQC proof profile version")
    envelope_id = envelope["envelope_id"]
    if not isinstance(envelope_id, str) or not PQC_ENVELOPE_ID_RE.fullmatch(envelope_id):
        raise ProofError("envelope_id must match PQC-XXXXXX")

    resource_type = envelope["resource_type"]
    resource_id = envelope["resource_id"]
    if not isinstance(resource_type, str) or resource_type not in RESOURCE_ID_FIELDS:
        raise ProofError("unsupported resource_type")
    _, resource_pattern = RESOURCE_ID_FIELDS[resource_type]
    if not isinstance(resource_id, str) or not resource_pattern.fullmatch(resource_id):
        raise ProofError("resource_id does not match resource_type")
    if not isinstance(envelope["resource_hash"], str) or not HEX64_RE.fullmatch(envelope["resource_hash"]):
        raise ProofError("resource_hash must be 64 lowercase hexadecimal characters")

    issuer = envelope["issuer"]
    if not isinstance(issuer, Mapping) or set(issuer) != ISSUER_FIELDS:
        raise ProofError("issuer must contain exactly issuer_id and key_id")
    if not isinstance(issuer["issuer_id"], str) or not ISSUER_ID_RE.fullmatch(issuer["issuer_id"]):
        raise ProofError("issuer_id format is invalid")
    if not isinstance(issuer["key_id"], str) or not KEY_ID_RE.fullmatch(issuer["key_id"]):
        raise ProofError("key_id format is invalid")

    proof = envelope["proof"]
    if not isinstance(proof, Mapping) or set(proof) != PROOF_FIELDS:
        raise ProofError("proof has missing or unsupported fields")
    if proof["type"] != PQC_PROOF_TYPE:
        raise ProofError("unsupported proof algorithm; no algorithm fallback is allowed")
    _parse_datetime(proof["created"], "proof.created")
    if proof["proof_purpose"] != "assertion":
        raise ProofError("unsupported proof purpose")
    if proof["context"] != PQC_CONTEXT_TEXT:
        raise ProofError("unsupported proof context")
    _decode_b64url(proof["signature"], "proof.signature", MLDSA65_SIGNATURE_BYTES)


def validate_mldsa65_envelope(envelope: Mapping[str, Any]) -> None:
    """Validate the experimental ML-DSA-65 envelope structure only."""
    _validate_envelope(envelope)


def create_mldsa65_envelope(
    resource: Mapping[str, Any],
    *,
    envelope_id: str,
    resource_type: str,
    resource_id: str,
    issuer_id: str,
    key_id: str,
    private_seed_b64url: str,
    created_at: str,
) -> dict[str, Any]:
    """Create an experimental ML-DSA-65 detached proof for an exact resource."""
    _validate_resource_reference(resource, resource_type, resource_id)
    if not isinstance(envelope_id, str) or not PQC_ENVELOPE_ID_RE.fullmatch(envelope_id):
        raise ProofError("envelope_id must match PQC-XXXXXX")
    if not isinstance(issuer_id, str) or not ISSUER_ID_RE.fullmatch(issuer_id):
        raise ProofError("issuer_id format is invalid")
    if not isinstance(key_id, str) or not KEY_ID_RE.fullmatch(key_id):
        raise ProofError("key_id format is invalid")
    _parse_datetime(created_at, "created_at")

    private_seed = _decode_b64url(
        private_seed_b64url, "private_seed", MLDSA65_SEED_BYTES
    )
    private_key = MLDSA65PrivateKey.from_seed_bytes(private_seed)

    envelope: dict[str, Any] = {
        "profile": PQC_PROFILE,
        "envelope_id": envelope_id,
        "version": PQC_PROFILE_VERSION,
        "resource_type": resource_type,
        "resource_id": resource_id,
        "resource_hash": sha256_hex(resource),
        "issuer": {"issuer_id": issuer_id, "key_id": key_id},
        "proof": {
            "type": PQC_PROOF_TYPE,
            "created": created_at,
            "proof_purpose": "assertion",
            "context": PQC_CONTEXT_TEXT,
            "signature": "placeholder",
        },
    }
    signature = private_key.sign(canonical_bytes(_signing_document(envelope)), context=PQC_CONTEXT)
    envelope["proof"]["signature"] = _encode_b64url(signature)
    _validate_envelope(envelope)
    return envelope


def verify_mldsa65_envelope(
    envelope: Mapping[str, Any],
    resource: Mapping[str, Any],
    issuer_registry: Mapping[str, Any],
    *,
    at_time: str | None = None,
) -> dict[str, Any]:
    """Verify an experimental ML-DSA-65 envelope using an explicit registry.

    Registry shape is versioned independently from the production Ed25519
    registry. Unsupported/missing/retired keys fail closed; this function
    never attempts a classical-algorithm fallback.
    """
    _validate_envelope(envelope)
    _validate_resource_reference(resource, envelope["resource_type"], envelope["resource_id"])

    expected_hash = sha256_hex(resource)
    if envelope["resource_hash"] != expected_hash:
        return {
            "valid": False,
            "profile": PQC_PROFILE,
            "algorithm": PQC_PROOF_TYPE,
            "checks": {
                "structure": True, "resource_hash": False,
                "issuer_key": False, "signature": False,
            },
            "reason": "resource hash does not match the PQC envelope",
        }

    if not isinstance(issuer_registry, Mapping):
        raise ProofError("PQC issuer registry must be an object")
    if set(issuer_registry) != {"registry_id", "version", "issuers"}:
        raise ProofError("PQC issuer registry has missing or unsupported fields")
    if issuer_registry.get("registry_id") != "VERQIVIA-PQC-ISSUER-REGISTRY":
        raise ProofError("unsupported PQC issuer registry id")
    if issuer_registry.get("version") != PQC_PROFILE_VERSION:
        raise ProofError("unsupported PQC issuer registry version")
    issuers = issuer_registry.get("issuers")
    if not isinstance(issuers, list):
        raise ProofError("PQC issuer registry issuers must be an array")

    issuer_id = envelope["issuer"]["issuer_id"]
    key_id = envelope["issuer"]["key_id"]
    matched_issuers = [
        item for item in issuers
        if isinstance(item, Mapping) and item.get("issuer_id") == issuer_id
    ]
    if not matched_issuers:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "issuer is not present in the PQC registry",
        }
    if len(matched_issuers) != 1:
        raise ProofError("PQC registry contains duplicate issuer ids")
    issuer = matched_issuers[0]
    issuer_status = issuer.get("status")
    if not isinstance(issuer_status, str) or issuer_status not in {"ACTIVE", "DEMO"}:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "PQC issuer is not active",
        }
    if set(issuer) != {"issuer_id", "status", "keys"} or not isinstance(issuer.get("keys"), list):
        raise ProofError("PQC issuer registry entry is malformed")

    keys = [
        item for item in issuer["keys"]
        if isinstance(item, Mapping) and item.get("key_id") == key_id
    ]
    if not keys:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "PQC issuer key is not present in the registry",
        }
    if len(keys) != 1:
        raise ProofError("PQC registry contains duplicate key ids for issuer")
    key = keys[0]
    if set(key) - {"key_id", "type", "public_key", "status", "valid_from", "valid_until"}:
        raise ProofError("PQC key registry entry has unsupported fields")
    if not {"key_id", "type", "public_key", "status"}.issubset(key):
        raise ProofError("PQC key registry entry is missing required fields")
    if key["type"] != PQC_PROOF_TYPE:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "registry key algorithm does not match the declared PQC proof profile",
        }
    if key["status"] != "ACTIVE":
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "PQC issuer key is not active",
        }

    created = _parse_datetime(envelope["proof"]["created"], "proof.created")
    valid_from = _parse_datetime(key["valid_from"], "key.valid_from") if key.get("valid_from") else None
    valid_until = _parse_datetime(key["valid_until"], "key.valid_until") if key.get("valid_until") else None
    if valid_from and valid_until and valid_from >= valid_until:
        raise ProofError("PQC key validity window is empty or reversed")
    if valid_from and created < valid_from:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "proof was created before the PQC key became valid",
        }
    if valid_until and created >= valid_until:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "proof was created at or after PQC key expiry",
        }

    # A caller may request a specific historical observation time. If omitted,
    # use the current UTC time so a future-dated proof never passes by default.
    observed = _parse_datetime(at_time, "at_time") if at_time is not None else datetime.now(timezone.utc)
    if valid_from and observed < valid_from:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "PQC key was not yet valid at the requested verification time",
        }
    if valid_until and observed >= valid_until:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": False, "signature": False},
            "reason": "PQC key was expired at the requested verification time",
        }
    if created > observed:
        return {
            "valid": False, "profile": PQC_PROFILE, "algorithm": PQC_PROOF_TYPE,
            "checks": {"structure": True, "resource_hash": True, "issuer_key": True, "signature": False},
            "reason": "proof was created after the requested verification time",
        }

    public_bytes = _decode_b64url(
        key["public_key"], "PQC key public_key", MLDSA65_PUBLIC_KEY_BYTES
    )
    signature = _decode_b64url(
        envelope["proof"]["signature"], "proof.signature", MLDSA65_SIGNATURE_BYTES
    )
    public_key = MLDSA65PublicKey.from_public_bytes(public_bytes)
    try:
        public_key.verify(
            signature,
            canonical_bytes(_signing_document(envelope)),
            context=PQC_CONTEXT,
        )
    except InvalidSignature:
        return {
            "valid": False,
            "profile": PQC_PROFILE,
            "algorithm": PQC_PROOF_TYPE,
            "checks": {
                "structure": True, "resource_hash": True,
                "issuer_key": True, "signature": False,
            },
            "reason": "ML-DSA-65 signature verification failed",
        }

    return {
        "valid": True,
        "profile": PQC_PROFILE,
        "algorithm": PQC_PROOF_TYPE,
        "checks": {
            "structure": True, "resource_hash": True,
            "issuer_key": True, "signature": True,
        },
        "issuer_id": issuer_id,
        "key_id": key_id,
        "created": envelope["proof"]["created"],
        "resource_hash": expected_hash,
    }
