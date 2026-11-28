from __future__ import annotations

import copy
import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import urlparse

NOTHING_ID_RE = re.compile(r"^NTH-[0-9]{6}$")
CLM_ID_RE = re.compile(r"^CLM-[0-9]{6}$")
EVM_ADDRESS_RE = re.compile(r"^0x[a-fA-F0-9]{40}$")
EVIDENCE_ID_RE = re.compile(r"^EVD-[0-9]{6}$")
VERIFICATION_EVENT_ID_RE = re.compile(r"^VER-[0-9]{6}$")


class EnrollmentValidationError(ValueError):
    pass


def _clean_lines(values, field):
    if values is None:
        return []
    if not isinstance(values, list):
        raise EnrollmentValidationError(f"{field} must be an array")
    out = []
    for value in values:
        if not isinstance(value, str):
            raise EnrollmentValidationError(f"{field} must contain only strings")
        cleaned = value.strip()
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out


def _validate_url(value: str, field: str) -> str:
    if not value:
        return ""
    parsed = urlparse(value)
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        raise EnrollmentValidationError(f"{field} must be an absolute HTTP(S) URL")
    if len(value) > 500:
        raise EnrollmentValidationError(f"{field} is too long")
    return value


def _canonical(value) -> str:
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )


@dataclass(frozen=True)
class RegistrationDraft:
    name: str
    type: str = "business"
    website: str = ""
    domains: tuple[str, ...] = ()
    channels: tuple[str, ...] = ()
    description: str = ""

    @classmethod
    def from_mapping(cls, payload: dict) -> "RegistrationDraft":
        if not isinstance(payload, dict):
            raise EnrollmentValidationError("registration must be an object")
        allowed = {
            "name",
            "type",
            "website",
            "domains",
            "channels",
            "description",
        }
        extra = set(payload) - allowed
        if extra:
            raise EnrollmentValidationError(
                f"unsupported registration properties: {sorted(extra)}"
            )
        name = str(payload.get("name", "")).strip()
        if not 1 <= len(name) <= 180:
            raise EnrollmentValidationError("name must contain 1-180 characters")
        identity_type = str(payload.get("type", "business")).strip()
        if identity_type not in {"business", "brand", "digital_channel"}:
            raise EnrollmentValidationError("unsupported registration type")
        website = _validate_url(
            str(payload.get("website", "")).strip(),
            "website",
        )
        domains = _clean_lines(payload.get("domains", []), "domains")
        channels = _clean_lines(payload.get("channels", []), "channels")
        if len(domains) > 50:
            raise EnrollmentValidationError("too many domains")
        if len(channels) > 50:
            raise EnrollmentValidationError("too many channels")
        description = str(payload.get("description", "")).strip()
        if len(description) > 2000:
            raise EnrollmentValidationError("description is too long")
        for domain in domains:
            if len(domain) > 253 or any(char.isspace() for char in domain):
                raise EnrollmentValidationError("domains must be non-empty host-like values")
        for channel in channels:
            if len(channel) > 500:
                raise EnrollmentValidationError("channel URL is too long")
        return cls(
            name,
            identity_type,
            website,
            tuple(domains),
            tuple(channels),
            description,
        )

    def as_dict(self) -> dict:
        return {
            "name": self.name,
            "type": self.type,
            "website": self.website,
            "domains": list(self.domains),
            "channels": list(self.channels),
            "description": self.description,
        }

    def canonical_json(self) -> str:
        return _canonical(self.as_dict())

    def digest(self) -> str:
        return hashlib.sha256(self.canonical_json().encode("utf-8")).hexdigest()


def validate_wallet_address(value: str) -> str:
    address = str(value or "").strip()
    if not EVM_ADDRESS_RE.fullmatch(address):
        raise EnrollmentValidationError("wallet_address must be a valid EVM address")
    return address.lower()


def normalize_chain_id(value: str) -> str:
    raw = str(value or "").strip().lower()
    if not re.fullmatch(r"0x[0-9a-f]+", raw):
        raise EnrollmentValidationError("chain_id must be a hexadecimal EVM chain id")
    return raw


def _numeric_candidate(digest: str, offset: int = 0) -> str:
    start = (offset * 8) % (len(digest) - 8)
    number = int(digest[start : start + 8], 16) % 1_000_000
    return f"NTH-{number:06d}"


def build_organization_controlled_identity(
    draft: RegistrationDraft,
    nothing_id: str,
    *,
    authorization_method: str,
    controlled_domain: str,
    now: datetime | None = None,
    validity_days: int = 30,
) -> dict:
    if not NOTHING_ID_RE.fullmatch(nothing_id):
        raise EnrollmentValidationError("invalid Nothing ID")
    controlled_domain = controlled_domain.strip().lower().rstrip(".")
    if not controlled_domain or "." not in controlled_domain:
        raise EnrollmentValidationError("invalid controlled organization domain")
    if isinstance(validity_days, bool) or not isinstance(validity_days, int):
        raise EnrollmentValidationError("validity_days must be an integer from 1 to 365")
    if not 1 <= validity_days <= 365:
        raise EnrollmentValidationError("validity_days must be between 1 and 365")
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None or now.utcoffset() is None:
        raise EnrollmentValidationError("now must include a timezone")
    now = now.astimezone(timezone.utc).replace(microsecond=0)
    checked_at = now.isoformat().replace("+00:00", "Z")
    valid_until = (now + timedelta(days=validity_days)).isoformat().replace("+00:00", "Z")
    digest = draft.digest()
    claims = []

    claims.append(
        {
            "claim_id": claim_id_for(digest, 0),
            "statement": (
                f"The registrant demonstrated control of the organization domain "
                f"'{controlled_domain}' and authenticated a principal bound to that domain."
            ),
            "status": "SOURCE-VERIFIED",
            "source": {
                "type": "domain_control",
                "reference": f"_nothing-challenge.{controlled_domain} (DNS TXT)",
                "checked_at": checked_at,
            },
            "authorization": {
                "status": "CONFIRMED",
                "method": authorization_method,
            },
            "valid_from": checked_at,
            "valid_until": valid_until,
        }
    )
    claims.append(
        {
            "claim_id": claim_id_for(digest, 1),
            "statement": f"The organization-controlled record identifies the business/brand name '{draft.name}'.",
            "status": "SELF-CLAIMED",
            "source": {
                "type": "official_website" if draft.website else "domain_control",
                "reference": draft.website or f"_nothing-challenge.{controlled_domain} (DNS TXT)",
                "checked_at": checked_at,
            },
                "authorization": {
                    "status": "CONFIRMED",
                    "method": authorization_method,
                },
            "valid_from": checked_at,
        }
    )
    if draft.website:
        claims.append(
            {
                "claim_id": claim_id_for(digest, 2),
                "statement": f"The registrant submitted the organization website {draft.website}.",
                "status": "SELF-CLAIMED",
                "source": {
                    "type": "official_website",
                    "reference": draft.website,
                    "checked_at": checked_at,
                },
                "authorization": {
                    "status": "CONFIRMED",
                    "method": authorization_method,
                },
                "valid_from": checked_at,
            }
        )

    return {
        "nothing_id": nothing_id,
        "version": "0.1",
        "subject": {
            "name": draft.name,
            "type": draft.type,
            **({"website": draft.website} if draft.website else {}),
        },
        "claims": claims,
        "revocation": {"status": "NOT_REVOKED"},
    }


def build_organization_controlled_bundle(
    draft: RegistrationDraft,
    nothing_id: str,
    *,
    authorization_method: str,
    controlled_domain: str,
    evidence_id: str,
    event_id: str,
    now: datetime | None = None,
    validity_days: int = 30,
) -> dict:
    """Build an atomic identity/evidence/event bundle for a successful DNS check."""
    if not EVIDENCE_ID_RE.fullmatch(evidence_id):
        raise EnrollmentValidationError("invalid evidence ID")
    if not VERIFICATION_EVENT_ID_RE.fullmatch(event_id):
        raise EnrollmentValidationError("invalid verification event ID")
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None or current.utcoffset() is None:
        raise EnrollmentValidationError("now must include a timezone")
    current = current.astimezone(timezone.utc).replace(microsecond=0)
    checked_at = current.isoformat().replace("+00:00", "Z")
    domain = controlled_domain.strip().lower().rstrip(".")
    identity = build_organization_controlled_identity(
        draft,
        nothing_id,
        authorization_method=authorization_method,
        controlled_domain=domain,
        now=current,
        validity_days=validity_days,
    )
    domain_claim = identity["claims"][0]
    record_name = f"_nothing-challenge.{domain}"
    evidence = {
        "evidence_id": evidence_id,
        "version": "0.1",
        "type": "domain_control",
        "source": {
            "reference": f"dns-txt:{record_name}",
            "title": "VERQIVIA DNS TXT domain-control challenge",
            "publisher": "VERQIVIA enrollment gateway",
            "accessed_at": checked_at,
        },
        "collected_at": checked_at,
        "integrity": {"method": "none"},
        "notes": (
            "A matching, unexpired VERQIVIA DNS TXT challenge was observed. "
            "This records domain control at check time; it does not establish "
            "legal ownership or guarantee ongoing control."
        ),
    }
    event = {
        "event_id": event_id,
        "version": "0.1",
        "occurred_at": checked_at,
        "subject": nothing_id,
        "claim_id": domain_claim["claim_id"],
        "procedure": {
            "id": "NOTHING-DOMAIN-CONTROL-CHECK",
            "version": "0.1",
        },
        "verifier": {
            "type": "automated",
            "identifier": "verqivia-enrollment-gateway",
        },
        "evidence": [evidence_id],
        "result": {
            "status": "SOURCE-VERIFIED",
            "scope": (
                f"Control of DNS TXT record {record_name} was demonstrated at "
                f"{checked_at}. This is not a legal ownership determination; "
                "the claim has a separate finite validity window."
            ),
            "reason": "Matching unexpired signed VERQIVIA DNS challenge observed.",
        },
    }
    return {
        "identities": [identity],
        "evidence": [evidence],
        "verification_events": [event],
    }


def build_domain_control_refresh_bundle(
    identity: dict,
    *,
    controlled_domain: str,
    evidence_id: str,
    event_id: str,
    supersedes_event_id: str | None,
    now: datetime | None = None,
    validity_days: int = 30,
    challenge_digest: str,
) -> dict:
    """Build an atomic refresh bundle for an already registered domain claim.

    Only the recorded domain-control claim is refreshed. Other claims and the
    identity's revocation state are preserved. A refresh event supersedes the
    previous current event for this same claim when one exists.
    """
    from src.nothing_verify import validate_identity

    if not EVIDENCE_ID_RE.fullmatch(evidence_id):
        raise EnrollmentValidationError("invalid evidence ID")
    if not VERIFICATION_EVENT_ID_RE.fullmatch(event_id):
        raise EnrollmentValidationError("invalid verification event ID")
    if supersedes_event_id is not None and not VERIFICATION_EVENT_ID_RE.fullmatch(
        supersedes_event_id
    ):
        raise EnrollmentValidationError("invalid superseded verification event ID")
    if not re.fullmatch(r"[a-f0-9]{64}", challenge_digest):
        raise EnrollmentValidationError("challenge_digest must be a lowercase SHA-256 digest")
    if isinstance(validity_days, bool) or not isinstance(validity_days, int):
        raise EnrollmentValidationError("validity_days must be an integer from 1 to 365")
    if not 1 <= validity_days <= 365:
        raise EnrollmentValidationError("validity_days must be between 1 and 365")

    domain = str(controlled_domain or "").strip().lower().rstrip(".")
    if not domain or "." not in domain or any(ch.isspace() for ch in domain):
        raise EnrollmentValidationError("controlled_domain is invalid")
    if identity.get("revocation", {}).get("status") == "REVOKED":
        raise EnrollmentValidationError("a revoked identity cannot be domain-refreshed")

    current = now or datetime.now(timezone.utc)
    if not isinstance(current, datetime) or current.tzinfo is None or current.utcoffset() is None:
        raise EnrollmentValidationError("now must include a timezone")
    current = current.astimezone(timezone.utc).replace(microsecond=0)
    checked_at = current.isoformat().replace("+00:00", "Z")
    valid_until = (current + timedelta(days=validity_days)).isoformat().replace("+00:00", "Z")
    record_name = f"_nothing-challenge.{domain}"
    expected_reference = f"{record_name} (DNS TXT)"

    updated_identity = copy.deepcopy(identity)
    claims = updated_identity.get("claims", [])
    matches = [
        claim for claim in claims
        if isinstance(claim, dict)
        and claim.get("source", {}).get("type") == "domain_control"
        and claim.get("source", {}).get("reference") == expected_reference
    ]
    if len(matches) != 1:
        raise EnrollmentValidationError(
            "identity must have exactly one domain-control claim for the requested domain"
        )
    claim = matches[0]
    if claim.get("status") != "SOURCE-VERIFIED":
        raise EnrollmentValidationError(
            "only an active SOURCE-VERIFIED domain-control claim can be refreshed"
        )
    claim["valid_from"] = checked_at
    claim["valid_until"] = valid_until
    claim.setdefault("source", {})["checked_at"] = checked_at
    validate_identity(updated_identity)

    evidence = {
        "evidence_id": evidence_id,
        "version": "0.1",
        "type": "domain_control",
        "source": {
            "reference": f"dns-txt:{record_name}",
            "title": "VERQIVIA DNS TXT domain-control refresh",
            "publisher": "VERQIVIA enrollment gateway",
            "accessed_at": checked_at,
        },
        "collected_at": checked_at,
        "integrity": {"method": "none"},
        "notes": (
            "A matching, unexpired VERQIVIA DNS TXT challenge was observed during "
            f"a domain-control refresh. challenge_sha256={challenge_digest}. "
            "This records control at check time; it is not legal ownership proof."
        ),
    }
    event = {
        "event_id": event_id,
        "version": "0.1",
        "occurred_at": checked_at,
        "subject": updated_identity["nothing_id"],
        "claim_id": claim["claim_id"],
        "procedure": {
            "id": "NOTHING-DOMAIN-CONTROL-CHECK",
            "version": "0.1",
        },
        "verifier": {
            "type": "automated",
            "identifier": "verqivia-enrollment-gateway",
        },
        "evidence": [evidence_id],
        "result": {
            "status": "SOURCE-VERIFIED",
            "scope": (
                f"Control of DNS TXT record {record_name} was re-demonstrated "
                f"at {checked_at}. This is not a legal ownership determination; "
                "the claim has a new finite validity window."
            ),
            "reason": "Matching unexpired signed VERQIVIA DNS challenge observed during refresh.",
        },
    }
    if supersedes_event_id:
        event["supersedes"] = supersedes_event_id

    return {
        "identities": [updated_identity],
        "evidence": [evidence],
        "verification_events": [event],
    }


def candidate_nothing_ids(draft_digest: str, limit: int = 64) -> list[str]:
    if not re.fullmatch(r"[0-9a-f]{64}", draft_digest):
        raise EnrollmentValidationError(
            "draft_digest must be a lowercase SHA-256 digest"
        )
    if not 1 <= limit <= 64:
        raise EnrollmentValidationError("candidate limit must be between 1 and 64")
    candidates: list[str] = []
    for offset in range(limit):
        # Re-hash after the first eight digest windows so the allocator has
        # enough deterministic candidates without relying on a large integer.
        source = draft_digest if offset < 8 else hashlib.sha256(
            f"{draft_digest}:candidate:{offset}".encode("utf-8")
        ).hexdigest()
        candidate = _numeric_candidate(source, offset % 8)
        if candidate not in candidates:
            candidates.append(candidate)
    return candidates


def allocate_nothing_id(draft_digest: str, existing_ids=()) -> str:
    occupied = set(existing_ids)
    for candidate in candidate_nothing_ids(draft_digest):
        if candidate not in occupied:
            return candidate
    raise EnrollmentValidationError(
        "could not allocate a free Nothing ID from the deterministic candidate set"
    )


def claim_id_for(draft_digest: str, index: int) -> str:
    if index < 0:
        raise EnrollmentValidationError("claim index cannot be negative")
    raw = hashlib.sha256(
        f"{draft_digest}:claim:{index}".encode()
    ).hexdigest()
    return f"CLM-{int(raw[:8], 16) % 1_000_000:06d}"


def build_self_claimed_identity(
    draft: RegistrationDraft,
    nothing_id: str,
    *,
    now: datetime | None = None,
) -> dict:
    if not NOTHING_ID_RE.fullmatch(nothing_id):
        raise EnrollmentValidationError("invalid Nothing ID")
    now = now or datetime.now(timezone.utc)
    digest = draft.digest()
    claims = []
    statements = [
        f"Registrant submitted the business/brand name '{draft.name}'.",
        *(
            [f"Registrant states the official website is {draft.website}."]
            if draft.website
            else []
        ),
        *(
            [
                "Registrant submitted these official domains: "
                + ", ".join(draft.domains)
                + "."
            ]
            if draft.domains
            else []
        ),
        *(
            [
                "Registrant submitted these official digital channels: "
                + ", ".join(draft.channels)
                + "."
            ]
            if draft.channels
            else []
        ),
    ]
    for index, statement in enumerate(statements):
        claims.append(
            {
                "claim_id": claim_id_for(digest, index),
                "statement": statement,
                "status": "SELF-CLAIMED",
            }
        )
    return {
        "nothing_id": nothing_id,
        "version": "0.1",
        "subject": {
            "name": draft.name,
            "type": draft.type,
            **({"website": draft.website} if draft.website else {}),
        },
        "claims": claims,
        "revocation": {"status": "NOT_REVOKED"},
    }
