"""Build an additive VERQIVIA Portable Verification Profile.

The profile is an exchange representation layered on top of the v0.1 protocol.
It does not change the v0.1 contracts and does not claim legal ownership or
universal trust.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Mapping

from src.nothing_protocol import resolve_claim_relationships
from src.nothing_verify import (
    evaluate_claim_validity,
    validate_evidence,
    validate_identity,
    validate_verification_event,
)

PROFILE_TYPE = "VERQIVIA-PORTABLE-VERIFICATION-PROFILE"
PROFILE_VERSION = "0.3-draft"


def _require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def _clean_optional_str(value: Any, field: str) -> str | None:
    if value is None:
        return None
    _require(isinstance(value, str) and value.strip(), f"{field} must be a non-empty string")
    return value.strip()


def _evidence_provenance_assessment(
    evidence_ids: list[str], evidence_by_id: Mapping[str, Mapping[str, Any]]
) -> dict[str, Any]:
    """Assess source-attribution metadata presence; never infer evidence truth."""
    unique_ids = list(dict.fromkeys(evidence_ids))
    if not unique_ids:
        return {
            "status": "NO_EVIDENCE",
            "evidence_count": 0,
            "complete_count": 0,
            "missing": [],
            "interpretation": (
                "No evidence is referenced by this claim. This is not a claim "
                "truth or credibility assessment."
            ),
        }

    required_fields = ("title", "publisher", "accessed_at")
    missing: list[dict[str, Any]] = []
    complete_count = 0
    unresolved = False

    for evidence_id in unique_ids:
        record = evidence_by_id.get(evidence_id)
        if record is None:
            unresolved = True
            missing.append(
                {"evidence_id": evidence_id, "fields": ["evidence_record"]}
            )
            continue

        source = record.get("source")
        source = source if isinstance(source, Mapping) else {}
        absent = [
            field
            for field in required_fields
            if not isinstance(source.get(field), str)
            or not source.get(field).strip()
        ]
        if absent:
            missing.append(
                {
                    "evidence_id": evidence_id,
                    "fields": ["source." + field for field in absent],
                }
            )
        else:
            complete_count += 1

    status = (
        "UNRESOLVED"
        if unresolved
        else "PROVENANCE_COMPLETE"
        if complete_count == len(unique_ids)
        else "PROVENANCE_PARTIAL"
    )
    return {
        "status": status,
        "evidence_count": len(unique_ids),
        "complete_count": complete_count,
        "missing": missing,
        "interpretation": (
            "This assessment checks whether the recommended source-attribution "
            "fields are populated. It does not authenticate the publisher, prove "
            "that a source is authoritative, or establish that a claim is true."
        ),
    }


def _utc_datetime(value: str) -> datetime:
    normalized = value[:-1] + "+00:00" if value.endswith(("Z", "z")) else value
    parsed = datetime.fromisoformat(normalized)
    _require(parsed.tzinfo is not None and parsed.utcoffset() is not None,
             "source.accessed_at must include a timezone")
    return parsed.astimezone(timezone.utc)


def _evidence_freshness_assessment(
    evidence_ids: list[str],
    evidence_by_id: Mapping[str, Mapping[str, Any]],
    procedure: Mapping[str, Any] | None,
    *,
    as_of: datetime | None = None,
) -> dict[str, Any]:
    """Evaluate source age only against explicit limits in the exact procedure version."""
    unique_ids = list(dict.fromkeys(evidence_ids))
    if not unique_ids:
        return {
            "state": "NO_EVIDENCE",
            "evidence_count": 0,
            "assessed_count": 0,
            "details": [],
            "interpretation": "No evidence is attached to the current verification event.",
        }

    current = as_of or datetime.now(timezone.utc)
    _require(
        isinstance(current, datetime)
        and current.tzinfo is not None
        and current.utcoffset() is not None,
        "as_of must be a timezone-aware datetime",
    )
    current = current.astimezone(timezone.utc)
    evaluated_at = current.replace(microsecond=0).isoformat().replace("+00:00", "Z")
    policies = procedure.get("evidence_freshness", {}) if procedure else {}
    details: list[dict[str, Any]] = []
    assessed_count = 0

    for evidence_id in unique_ids:
        record = evidence_by_id.get(evidence_id)
        if record is None:
            details.append({"evidence_id": evidence_id, "state": "UNRESOLVED"})
            continue

        source = record.get("source")
        source = source if isinstance(source, Mapping) else {}
        accessed_at = source.get("accessed_at")
        policy = policies.get(record.get("type")) if isinstance(policies, Mapping) else None
        detail: dict[str, Any] = {"evidence_id": evidence_id}

        if isinstance(accessed_at, str) and accessed_at.strip():
            checked = _utc_datetime(accessed_at)
            age_seconds = -1 if checked > current else int((current - checked).total_seconds())
            detail["accessed_at"] = accessed_at
            detail["age_seconds"] = age_seconds
        else:
            age_seconds = None

        if age_seconds is not None and age_seconds < 0:
            detail["state"] = "FUTURE_TIMESTAMP"
        elif not isinstance(policy, Mapping):
            detail["state"] = "POLICY_NOT_CONFIGURED"
        elif age_seconds is None:
            detail["state"] = "UNKNOWN_TIMESTAMP"
        else:
            max_age_seconds = policy["max_age_seconds"]
            detail["max_age_seconds"] = max_age_seconds
            detail["state"] = "STALE" if age_seconds > max_age_seconds else "FRESH"
            assessed_count += 1
        details.append(detail)

    states = [item["state"] for item in details]
    if "UNRESOLVED" in states:
        state = "UNRESOLVED"
    elif "STALE" in states:
        state = "STALE"
    elif "FUTURE_TIMESTAMP" in states:
        state = "FUTURE_TIMESTAMP"
    elif "UNKNOWN_TIMESTAMP" in states:
        state = "UNKNOWN_TIMESTAMP"
    elif all(value == "FRESH" for value in states):
        state = "FRESH"
    elif all(value == "POLICY_NOT_CONFIGURED" for value in states):
        state = "UNASSESSED"
    else:
        state = "PARTIALLY_ASSESSED"

    return {
        "state": state,
        "evaluated_at": evaluated_at,
        "evidence_count": len(unique_ids),
        "assessed_count": assessed_count,
        "details": details,
        "interpretation": (
            "Source freshness is evaluated only against maximum-age limits explicitly "
            "defined by the exact verification procedure version. Missing policies are "
            "unassessed. A stale source triggers rechecking; it does not by itself prove "
            "that the claim is false, invalid, or revoked."
        ),
    }


def build_portable_profile(
    identity: Mapping[str, Any],
    *,
    verification_events: list[Mapping[str, Any]] | None = None,
    evidence_records: list[Mapping[str, Any]] | None = None,
    procedure_registry: Mapping[str, Any] | None = None,
    identifiers: list[Mapping[str, Any]] | None = None,
    domains: list[Mapping[str, Any]] | None = None,
    relationships: list[Mapping[str, Any]] | None = None,
    public_verify_url: str | None = None,
    api_url: str | None = None,
    discovery_url: str | None = None,
    interop: Mapping[str, str] | None = None,
    cryptographic_proofs: list[Mapping[str, Any]] | None = None,
    as_of: datetime | None = None,
) -> dict[str, Any]:
    """Build a profile, evaluating explicit validity windows at ``as_of`` or now."""
    validate_identity(identity)

    events = verification_events or []
    evidence = evidence_records or []
    if events or evidence:
        _require(
            verification_events is not None
            and evidence_records is not None
            and procedure_registry is not None,
            "verification_events, evidence_records and procedure_registry are required together",
        )
        for record in evidence:
            validate_evidence(record)
        for event in events:
            validate_verification_event(event)
        resolution = resolve_claim_relationships(
            identity, evidence, events, procedure_registry
        )
    else:
        resolution = {
            "resolution_version": "none",
            "verification_event_count": 0,
            "evidence_count": 0,
            "claims": {},
        }

    claims_report = resolution["claims"]
    events_by_id = {event["event_id"]: event for event in events}
    evidence_by_id = {record["evidence_id"]: record for record in evidence}
    procedures_by_key = {
        (item["id"], item["version"]): item
        for item in (procedure_registry or {}).get("procedures", [])
    }
    profile_claims: list[dict[str, Any]] = []
    for claim in identity["claims"]:
        report = claims_report.get(claim["claim_id"], {})
        current_status = report.get("current_status")
        item: dict[str, Any] = {
            "claim_id": claim["claim_id"],
            "statement": claim["statement"],
            "status": current_status or claim["status"],
            "validity": evaluate_claim_validity(claim, as_of=as_of),
        }
        for field in ("valid_from", "valid_until"):
            if claim.get(field):
                item[field] = claim[field]
        current_event = None
        current_procedure = None
        if report.get("current_event_id"):
            current_event_id = report["current_event_id"]
            item["current_event_id"] = current_event_id
            current_event = events_by_id.get(current_event_id)
            if current_event:
                result = current_event.get("result", {})
                if result.get("scope"):
                    item["scope"] = result["scope"]
                procedure_ref = current_event.get("procedure", {})
                current_procedure = procedures_by_key.get(
                    (procedure_ref.get("id"), procedure_ref.get("version"))
                )
        evidence_ids = report.get("evidence_ids", [])
        if evidence_ids:
            item["evidence_ids"] = evidence_ids
        item["evidence_provenance"] = _evidence_provenance_assessment(
            evidence_ids, evidence_by_id
        )
        item["evidence_freshness"] = _evidence_freshness_assessment(
            current_event.get("evidence", []) if current_event else [],
            evidence_by_id,
            current_procedure,
            as_of=as_of,
        )
        profile_claims.append(item)

    subject = {
        "name": identity["subject"]["name"],
        "type": identity["subject"]["type"],
    }
    website = identity["subject"].get("website")
    if website is not None:
        subject["website"] = website

    normalized_domains: list[dict[str, Any]] = []
    for domain in domains or []:
        item = dict(domain)
        item["validity"] = evaluate_claim_validity(item, as_of=as_of)
        normalized_domains.append(item)

    normalized_relationships: list[dict[str, Any]] = []
    for relationship in relationships or []:
        item = dict(relationship)
        item["validity"] = evaluate_claim_validity(item, as_of=as_of)
        normalized_relationships.append(item)

    profile: dict[str, Any] = {
        "profile_type": PROFILE_TYPE,
        "profile_version": PROFILE_VERSION,
        "verqivia_id": identity["nothing_id"],
        "subject": subject,
        "status": (
            "REVOKED"
            if identity.get("revocation", {}).get("status") == "REVOKED"
            else "ACTIVE"
        ),
        "identifiers": identifiers or [],
        "domains": normalized_domains,
        "claims": profile_claims,
        "relationships": normalized_relationships,
        "verification": {
            "resolution_version": resolution.get("resolution_version", "none"),
            "verification_event_count": resolution.get("verification_event_count", 0),
            "evidence_count": resolution.get("evidence_count", 0),
        },
        "links": {
            "verify": _clean_optional_str(public_verify_url, "public_verify_url")
            or f"/verify.html?id={identity['nothing_id']}"
        },
        "interop": {
            "w3c_vc": "adapter_planned",
            "openid4vci": "adapter_planned",
            "gleif_lei": "not_present",
            "bimi": "not_present",
            "gs1_digital_link": "adapter_planned",
        },
        "disclaimer": (
            "Experimental VERQIVIA profile. It is not a trademark registration, "
            "legal certification or universal trust score."
        ),
    }

    if cryptographic_proofs:
        normalized_proofs: list[dict[str, Any]] = []
        for proof in cryptographic_proofs:
            envelope_id = _clean_optional_str(
                proof.get("envelope_id"), "proof.envelope_id"
            )
            resource_hash = _clean_optional_str(
                proof.get("resource_hash"), "proof.resource_hash"
            )
            _require(envelope_id is not None, "proof.envelope_id is required")
            _require(resource_hash is not None, "proof.resource_hash is required")
            verification = proof.get("verification")
            _require(
                isinstance(verification, Mapping),
                "proof.verification must be an object",
            )
            proof_state = _clean_optional_str(
                verification.get("state"), "proof.verification.state"
            )
            proof_valid = verification.get("valid")
            proof_url = _clean_optional_str(proof.get("url"), "proof.url")
            _require(
                proof_state in {"VALID", "INVALID", "UNAVAILABLE"},
                "proof.verification.state must be VALID, INVALID or UNAVAILABLE",
            )
            _require(
                isinstance(proof_valid, bool),
                "proof.verification.valid must be a boolean",
            )
            _require(
                proof_valid == (proof_state == "VALID"),
                "proof.verification.valid must agree with state",
            )
            _require(proof_url is not None, "proof.url is required")
            _require(
                len(resource_hash) == 64
                and all(ch in "0123456789abcdef" for ch in resource_hash),
                "proof.resource_hash must be 64 lowercase hexadecimal characters",
            )
            normalized_proofs.append(
                {
                    "envelope_id": envelope_id,
                    "resource_hash": resource_hash,
                    "verification": {
                        "valid": proof_valid,
                        "state": proof_state,
                    },
                    "url": proof_url,
                }
            )
        profile["proofs"] = normalized_proofs

    if api_url:
        profile["links"]["api"] = _clean_optional_str(api_url, "api_url")
    if discovery_url:
        profile["links"]["discovery"] = _clean_optional_str(
            discovery_url, "discovery_url"
        )
    if interop:
        for key, value in interop.items():
            if key in profile["interop"]:
                profile["interop"][key] = value

    return profile
