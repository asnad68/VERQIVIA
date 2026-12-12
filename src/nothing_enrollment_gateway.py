"""Public paid-enrollment gateway for VERQIVIA.

The gateway is deployment-gated. It creates an invoice from an operator-defined
price, asks the browser wallet to send a native EVM payment, verifies the mined
transaction server-side, settles it through the existing Payment Core, and only
then writes a SELF-CLAIMED identity record.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import threading
import time
import uuid
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qs, urlparse

from src.nothing_billing import ConfirmationPolicy, SubscriptionBillingService
from src.nothing_chain_adapters import EvmJsonRpcAdapter
from src.nothing_enrollment import (
    EnrollmentValidationError,
    RegistrationDraft,
    candidate_nothing_ids,
    validate_wallet_address,
    normalize_chain_id,
    build_self_claimed_identity,
    build_organization_controlled_bundle,
)
from src.nothing_postgres import PostgreSQLNothingStore
from src.nothing_company_review import (
    CompanyReviewError,
    email_status as company_review_email_status,
    send_test_email as send_company_review_test_email,
    send_company_review_invitation,
    get_company_review_details,
    send_company_review_code,
    submit_company_review_response,
    list_admin_company_review_requests,
    get_admin_company_review_request,
    resolve_company_review_request,
    get_public_company_review_status,
)
from src.nothing_payments import PaymentInvoice
from src.nothing_store import (
    ConflictError,
    NotFoundError,
    StoreError,
    _content_hash,
)
from src.nothing_identity_control import (
    IdentityControlError,
    verify_google_id_token,
    verify_google_workspace_principal,
    build_domain_challenge,
    build_siwe_message,
    domain_from_url,
    evaluate_official_claim,
    issue_domain_challenge_token,
    normalize_domain,
    verify_domain_challenge_token,
    verify_domain_txt,
    verify_siwe_signature,
)

HOST = os.getenv("NOTHING_ENROLLMENT_API_HOST", "0.0.0.0")
PORT = int(os.getenv("PORT") or os.getenv("NOTHING_ENROLLMENT_API_PORT", "8090"))
ENABLED = os.getenv("NOTHING_ENROLLMENT_ENABLED", "false").lower() in {"1", "true", "yes"}
PLAN_CODE = os.getenv("NOTHING_ENROLLMENT_PLAN_CODE", "business-registration").strip()
PRICE_ID = os.getenv("NOTHING_ENROLLMENT_PRICE_ID", "").strip()
VERIFY_BASE_URL = os.getenv("NOTHING_VERIFY_BASE_URL", "").strip().rstrip("/")
EVM_RPC_URL = os.getenv("NOTHING_ENROLLMENT_EVM_RPC_URL", "").strip()
EVM_NETWORK = os.getenv("NOTHING_ENROLLMENT_EVM_NETWORK", "ethereum").strip()
EVM_CHAIN_ID = int(os.getenv("NOTHING_ENROLLMENT_EVM_CHAIN_ID", "1"))
ACTOR = os.getenv("NOTHING_ENROLLMENT_ACTOR", "public-enrollment")
ALLOWED_ORIGIN = os.getenv("NOTHING_ENROLLMENT_ALLOWED_ORIGIN", "").strip()
MAX_BODY = max(1024, int(os.getenv("NOTHING_ENROLLMENT_MAX_BODY_BYTES", "65536")))
RATE_WINDOW = max(1, int(os.getenv("NOTHING_ENROLLMENT_RATE_WINDOW_SECONDS", "60")))
RATE_MAX = max(1, int(os.getenv("NOTHING_ENROLLMENT_RATE_LIMIT_MAX_REQUESTS", "10")))
HTTP_REQUEST_TIMEOUT_SECONDS = max(1.0, float(os.getenv("NOTHING_HTTP_REQUEST_TIMEOUT_SECONDS", "15")))
DOMAIN_CHALLENGE_SECRET = os.getenv("NOTHING_DOMAIN_CHALLENGE_SECRET", "").strip()
DOMAIN_CHALLENGE_TTL_SECONDS = max(300, min(86400, int(os.getenv("NOTHING_DOMAIN_CHALLENGE_TTL_SECONDS", "1800"))))
DOMAIN_VERIFICATION_VALIDITY_DAYS = max(
    1, min(365, int(os.getenv("NOTHING_DOMAIN_VERIFICATION_VALIDITY_DAYS", "30")))
)
IDENTITY_CONTROL_ENABLED = os.getenv("NOTHING_IDENTITY_CONTROL_ENABLED", "false").lower() in {"1", "true", "yes"}
WALLET_AUTH_ENABLED = os.getenv("NOTHING_WALLET_AUTH_ENABLED", "false").lower() in {"1", "true", "yes"}
WALLET_CHALLENGE_TTL_SECONDS = max(120, min(900, int(os.getenv("NOTHING_WALLET_CHALLENGE_TTL_SECONDS", "300"))))
PUBLIC_SITE_ORIGIN = os.getenv("NOTHING_PUBLIC_SITE_ORIGIN", "").strip().rstrip("/")
GOOGLE_CLIENT_ID = os.getenv("NOTHING_GOOGLE_CLIENT_ID", "").strip()
OFFICIAL_REGISTRATION_REQUIRED = os.getenv("NOTHING_OFFICIAL_REGISTRATION_REQUIRED", "false").lower() in {"1", "true", "yes"}


class RateLimiter:
    def __init__(self, *, max_keys: int | None = None) -> None:
        self._lock = threading.Lock()
        configured_max_keys = max_keys or int(
            os.getenv("NOTHING_ENROLLMENT_RATE_LIMIT_MAX_KEYS", "10000")
        )
        self.max_keys = max(1, configured_max_keys)
        self._windows: dict[str, tuple[float, int]] = {}

    def _prune_expired(self, now: float) -> None:
        cutoff = now - RATE_WINDOW
        for key, (started, _) in list(self._windows.items()):
            if started <= cutoff:
                self._windows.pop(key, None)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        normalized_key = str(key)
        with self._lock:
            if normalized_key not in self._windows and len(self._windows) >= self.max_keys:
                self._prune_expired(now)
                if len(self._windows) >= self.max_keys:
                    return False
            started, count = self._windows.get(normalized_key, (now, 0))
            if now - started >= RATE_WINDOW:
                started, count = now, 0
            if count >= RATE_MAX:
                self._windows[normalized_key] = (started, count)
                return False
            self._windows[normalized_key] = (started, count + 1)
            return True


RATE_LIMITER = RateLimiter()


def _json_bytes(payload: dict[str, Any]) -> bytes:
    return (json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode("utf-8")


def _safe_json(body: bytes) -> dict[str, Any]:
    if len(body) > MAX_BODY:
        raise EnrollmentValidationError("request body is too large")

    def reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in pairs:
            if key in result:
                raise EnrollmentValidationError(f"duplicate JSON property: {key}")
            result[key] = value
        return result

    try:
        value = json.loads(
            body.decode("utf-8"),
            object_pairs_hook=reject_duplicate_keys,
        )
    except UnicodeDecodeError as exc:
        raise EnrollmentValidationError("request body must be valid UTF-8 JSON") from exc
    except json.JSONDecodeError as exc:
        raise EnrollmentValidationError("request body must be valid JSON") from exc
    if not isinstance(value, dict):
        raise EnrollmentValidationError("request body must be a JSON object")
    return value


def _customer_ref(wallet: str) -> str:
    return SubscriptionBillingService.customer_ref_for_actor(wallet.lower())


def _require_enabled() -> None:
    if not ENABLED:
        raise RuntimeError("public enrollment is not activated on this deployment")
    missing = []
    for key, value in (
        ("NOTHING_ENROLLMENT_PRICE_ID", PRICE_ID),
        ("NOTHING_ENROLLMENT_EVM_RPC_URL", EVM_RPC_URL),
        ("NOTHING_VERIFY_BASE_URL", VERIFY_BASE_URL),
        ("NOTHING_ENROLLMENT_ALLOWED_ORIGIN", ALLOWED_ORIGIN),
    ):
        if not value:
            missing.append(key)
    if missing:
        raise RuntimeError("enrollment configuration is incomplete: " + ", ".join(missing))


def _services():
    store = PostgreSQLNothingStore.from_environment()
    billing = SubscriptionBillingService(
        store,
        policies={"ethereum": ConfirmationPolicy(required_confirmations=0, require_finality=True)},
    )
    return store, billing


def _configured_price(billing: SubscriptionBillingService) -> dict[str, Any]:
    for price in billing.list_prices():
        if price["price_id"] == PRICE_ID and price["plan_code"] == PLAN_CODE:
            return price
    raise NotFoundError("configured enrollment price does not exist")


def _iso_z(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _parse_aware_utc(value: Any, field: str) -> datetime:
    """Parse an offset-aware timestamp and normalize it to UTC."""
    if not isinstance(value, str) or not value.strip():
        raise ConflictError(f"{field} must be a timezone-aware timestamp")
    normalized = value[:-1] + "+00:00" if value.endswith(("Z", "z")) else value
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise ConflictError(f"{field} must be a valid timestamp") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ConflictError(f"{field} must include a timezone offset")
    return parsed.astimezone(timezone.utc)


def _validated_domain_control_time(
    challenge: dict[str, Any],
    authorization: dict[str, Any],
    *,
    now: datetime | None = None,
) -> datetime:
    """Validate persisted DNS-check provenance and return its actual check time."""
    issued_at = _parse_aware_utc(challenge.get("issued_at"), "authentication challenge issued_at")
    expires_at = _parse_aware_utc(challenge.get("expires_at"), "authentication challenge expires_at")
    checked_at = _parse_aware_utc(
        authorization.get("domain_control_checked_at"),
        "domain_control_checked_at",
    )
    authorized_at = _parse_aware_utc(
        authorization.get("authorized_at"),
        "authorized_at",
    )
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None or current.utcoffset() is None:
        raise ConflictError("current time must include a timezone offset")
    current = current.astimezone(timezone.utc)

    if expires_at <= current:
        raise ConflictError("official registration authorization has expired")
    if not issued_at <= checked_at <= authorized_at <= expires_at:
        raise ConflictError(
            "domain verification and authorization timestamps are inconsistent or outside the challenge window"
        )
    if authorized_at > current + timedelta(seconds=2):
        raise ConflictError("official authorization timestamp is in the future")

    digest = authorization.get("domain_control_challenge_digest")
    if not isinstance(digest, str) or re.fullmatch(r"[a-f0-9]{64}", digest) is None:
        raise ConflictError("official authorization lacks a valid domain-control challenge digest")
    return checked_at


def _require_identity_control() -> None:
    if not IDENTITY_CONTROL_ENABLED:
        raise RuntimeError("identity-control registration is not activated on this deployment")


def _require_wallet_auth() -> None:
    _require_identity_control()
    if not WALLET_AUTH_ENABLED:
        raise RuntimeError("wallet authentication is not activated on this deployment")


def _expected_public_origin() -> tuple[str, str]:
    if not PUBLIC_SITE_ORIGIN:
        raise RuntimeError("NOTHING_PUBLIC_SITE_ORIGIN is not configured")
    origin = PUBLIC_SITE_ORIGIN
    parsed = urlparse(origin)
    if parsed.scheme != "https" or not parsed.hostname:
        raise RuntimeError("NOTHING_PUBLIC_SITE_ORIGIN must be an absolute HTTPS URL")
    return origin, domain_from_url(origin)


def _verify_domain_control_at(domain: str, token: str) -> datetime | None:
    """Return the UTC DNS-observation timestamp only when the signed challenge is valid."""
    if len(DOMAIN_CHALLENGE_SECRET) < 32:
        raise RuntimeError("domain verification is not configured")
    if not verify_domain_challenge_token(token, domain, DOMAIN_CHALLENGE_SECRET):
        return None
    challenge = build_domain_challenge(domain, challenge=token)
    try:
        import dns.resolver
    except ImportError as exc:
        raise RuntimeError("dnspython is required for DNS domain verification") from exc
    resolver = dns.resolver.Resolver(configure=True)
    resolver.timeout = 5.0
    resolver.lifetime = 5.0
    matched = verify_domain_txt(challenge, resolver)
    if not matched:
        return None

    # Capture the observation time after DNS responds, then validate the signed
    # token against that exact instant. This avoids assigning a later time
    # after a scheduling delay or after the token has expired.
    checked_at = datetime.now(timezone.utc)
    if not verify_domain_challenge_token(
        token,
        domain,
        DOMAIN_CHALLENGE_SECRET,
        now=checked_at,
    ):
        return None
    return checked_at.astimezone(timezone.utc).replace(microsecond=0)


def _verify_domain_control(domain: str, token: str) -> bool:
    """Compatibility wrapper for callers that need only a boolean DNS result."""
    return _verify_domain_control_at(domain, token) is not None


def _hash_identifier(value: str) -> str:
    return hashlib.sha256(str(value).strip().encode("utf-8")).hexdigest()


def _registration_authorization(
    store: PostgreSQLNothingStore,
    challenge_id: str,
    wallet: str,
    registration: RegistrationDraft,
) -> dict[str, Any]:
    challenge = store.get_auth_challenge(challenge_id)
    if challenge["purpose"] not in {"wallet_siwe", "google_oidc"}:
        raise ConflictError("authentication challenge purpose is not valid for official registration")
    if challenge["authorization_status"] != "AUTHORIZED":
        raise ConflictError("official registration authorization is not active")
    if challenge["registration_consumed_at"]:
        raise ConflictError("official registration authorization has already been used")
    purpose = str(challenge["purpose"])
    if purpose == "wallet_siwe" and str(challenge["wallet_address"] or "").lower() != wallet.lower():
        raise ConflictError("official wallet authorization is bound to another wallet")
    if purpose not in {"wallet_siwe", "google_oidc"}:
        raise ConflictError("official registration authorization uses an unsupported method")
    authorization = challenge.get("authorization") or {}
    if not isinstance(authorization, dict):
        raise ConflictError("official registration authorization data is invalid")
    _validated_domain_control_time(challenge, authorization)
    if authorization.get("registration_digest") != registration.digest():
        raise ConflictError("official registration authorization does not match this registration")
    domain = normalize_domain(str(authorization.get("domain", "")))
    registration_domains = {normalize_domain(value) for value in registration.domains}
    if domain not in registration_domains:
        raise ConflictError("registered domains do not include the authorized organization domain")
    return authorization


def _read_body(handler: BaseHTTPRequestHandler) -> bytes:
    header = handler.headers.get("Content-Length")
    if header is None:
        raise EnrollmentValidationError("Content-Length is required")
    try:
        length = int(header)
    except ValueError as exc:
        raise EnrollmentValidationError("Content-Length must be an integer") from exc
    if length < 0 or length > MAX_BODY:
        raise EnrollmentValidationError("request body is too large")
    body = handler.rfile.read(length)
    if len(body) != length:
        raise EnrollmentValidationError("request body ended early")
    return body


def _public_identity(
    store: PostgreSQLNothingStore,
    billing: SubscriptionBillingService,
    invoice_id: str,
    wallet: str,
    draft: RegistrationDraft,
    *,
    authorization_challenge_id: str | None = None,
) -> dict[str, Any]:
    snapshot = billing.get_invoice(invoice_id=invoice_id, customer_ref=_customer_ref(wallet))
    if snapshot["status"] not in {"paid", "overpaid"} or not snapshot.get("entitlement"):
        raise ConflictError("payment has not activated the registration entitlement")

    digest = draft.digest()
    official = authorization_challenge_id is not None
    if OFFICIAL_REGISTRATION_REQUIRED and not official:
        raise ConflictError("official organization authorization is required for registration")

    idempotency_key = (
        f"enrollment:{invoice_id}:{digest}:"
        f"{authorization_challenge_id or 'self'}"
    )
    replay = store.get_ingestion_result(
        actor=ACTOR,
        idempotency_key=idempotency_key,
    )
    if replay is not None:
        identities = replay.data.get("identities", [])
        if len(identities) != 1 or not identities[0].get("id"):
            raise StoreError("stored enrollment idempotency result is invalid")
        return store.get_identity(str(identities[0]["id"])).record

    authorization = None
    if official:
        authorization = _registration_authorization(
            store,
            str(authorization_challenge_id),
            wallet,
            draft,
        )

    for candidate in candidate_nothing_ids(digest, 64):
        if official and authorization is not None:
            suffix = candidate.split("-", 1)[1]
            bundle = build_organization_controlled_bundle(
                draft,
                candidate,
                authorization_method=str(
                    authorization.get("authorization_method", "wallet_siwe+dns_txt")
                ),
                controlled_domain=str(authorization["domain"]),
                evidence_id=f"EVD-{suffix}",
                event_id=f"VER-{suffix}",
                domain_control_challenge_digest=str(
                    authorization["domain_control_challenge_digest"]
                ),
                now=_parse_aware_utc(
                    authorization["domain_control_checked_at"],
                    "domain_control_checked_at",
                ),
                validity_days=DOMAIN_VERIFICATION_VALIDITY_DAYS,
            )
            identity = bundle["identities"][0]
        else:
            identity = build_self_claimed_identity(draft, candidate)
            bundle = {
                "identities": [identity],
                "evidence": [],
                "verification_events": [],
            }

        try:
            existing = store.get_identity(candidate)
            if _content_hash(existing.record) != _content_hash(identity):
                continue
            if not official:
                return existing.record
            identity_already_exists = True
        except NotFoundError:
            existing = None
            identity_already_exists = False

        # IDs derived from the identity suffix are only used when free. If this
        # is an exact retry of a same-second identity, identical evidence/event
        # records can be reused; a conflicting record moves to another candidate.
        record_conflict = False
        for collection, getter, id_field in (
            ("evidence", store.get_evidence, "evidence_id"),
            ("verification_events", store.get_event, "event_id"),
        ):
            for expected in bundle[collection]:
                try:
                    stored_record = getter(expected[id_field])
                except NotFoundError:
                    continue
                if (
                    not identity_already_exists
                    or _content_hash(stored_record.record) != _content_hash(expected)
                ):
                    record_conflict = True
                    break
            if record_conflict:
                break
        if record_conflict:
            continue

        if identity_already_exists:
            all_records_match = True
            for collection, getter, id_field in (
                ("evidence", store.get_evidence, "evidence_id"),
                ("verification_events", store.get_event, "event_id"),
            ):
                for expected in bundle[collection]:
                    try:
                        stored_record = getter(expected[id_field])
                    except NotFoundError:
                        all_records_match = False
                        break
                    if _content_hash(stored_record.record) != _content_hash(expected):
                        all_records_match = False
                        break
                if not all_records_match:
                    break
            if all_records_match:
                return existing.record

        raw = json.dumps(
            bundle,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        stored = store.ingest_bundle(
            bundle,
            actor=ACTOR,
            idempotency_key=idempotency_key,
            request_sha256=hashlib.sha256(raw).hexdigest(),
            ingestion_id=str(uuid.uuid4()),
            authorization_challenge_id=(
                str(authorization_challenge_id)
                if official
                else None
            ),
            authorization_registration_digest=(
                digest if official else None
            ),
            authorization_wallet_address=(
                wallet if official
                else None
            ),
        )
        if getattr(stored, "replayed", False):
            identities = stored.data.get("identities", [])
            if len(identities) != 1 or not identities[0].get("id"):
                raise StoreError("stored enrollment idempotency result is invalid")
            return store.get_identity(str(identities[0]["id"])).record
        return identity
    raise EnrollmentValidationError("could not allocate a unique VERQIVIA ID")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self) -> None:
        super().setup()
        self.connection.settimeout(HTTP_REQUEST_TIMEOUT_SECONDS)
    server_version = "VERQIVIA-Enrollment/0.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        # Suppress raw request lines so malformed requests cannot leak credentials,
        # payment data, or query strings into enrollment logs.
        return

    def _send(self, status: int, payload: dict[str, Any] | None) -> None:
        body = _json_bytes(payload) if payload is not None else b""
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        origin = self.headers.get("Origin")
        if ALLOWED_ORIGIN and origin == ALLOWED_ORIGIN:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Idempotency-Key")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _error(self, status: int, code: str, detail: str) -> None:
        self._send(status, {"error": {"code": code, "detail": detail, "status": status}})

    def _limit(self) -> bool:
        if RATE_LIMITER.allow(self.client_address[0]):
            return True
        self._error(429, "RATE_LIMITED", "Too many enrollment requests.")
        return False

    def _origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        if not ALLOWED_ORIGIN:
            return False
        return origin.strip().rstrip("/") == ALLOWED_ORIGIN.rstrip("/")

    def _require_allowed_origin(self) -> bool:
        if self._origin_allowed():
            return True
        self._error(403, "ORIGIN_NOT_ALLOWED", "Browser origin is not authorized for this enrollment service.")
        return False

    def do_OPTIONS(self) -> None:
        if not self._origin_allowed():
            self._send(403, {"error": {"code": "ORIGIN_NOT_ALLOWED", "detail": "Browser origin is not authorized for this enrollment service.", "status": 403}})
            return
        self._send(204, None)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if not self._limit():
            return
        if path in {"/healthz", "/readyz"}:
            try:
                store = PostgreSQLNothingStore.from_environment()
                try:
                    healthy = bool(store.health())
                finally:
                    store.close()
            except Exception:
                healthy = False
            if path == "/healthz":
                self._send(200 if healthy else 503, {"status": "ok" if healthy else "degraded", "enabled": ENABLED, "database": healthy})
            else:
                self._send(200 if healthy else 503, {"status": "ready" if healthy else "not_ready", "database": healthy})
            return
        if path == "/v1/company-review/status":
            try:
                values = parse_qs(parsed.query, keep_blank_values=False)
                record_id = values.get("record_id", [""])[0]
                self._send(200, {"data": get_public_company_review_status(record_id)})
            except CompanyReviewError as exc:
                self._error(exc.status, exc.code, exc.detail)
            except Exception:
                self._error(503, "COMPANY_REVIEW_STATUS_UNAVAILABLE", "Company-review status is temporarily unavailable.")
            return

        if path == "/v1/admin/company-review/requests":
            try:
                values = parse_qs(parsed.query, keep_blank_values=False)
                status_filter = values.get("status", ["RESPONSE_RECEIVED_UNVERIFIED"])[0]
                result = list_admin_company_review_requests(self.headers.get("Authorization"), status_filter)
                self._send(200, {"data": result})
            except CompanyReviewError as exc:
                self._error(exc.status, exc.code, exc.detail)
            except Exception:
                self._error(503, "COMPANY_REVIEW_ADMIN_UNAVAILABLE", "The private review queue could not be read.")
            return

        if path == "/v1/admin/company-review/request":
            try:
                values = parse_qs(parsed.query, keep_blank_values=False)
                request_id = values.get("request_id", [""])[0]
                result = get_admin_company_review_request(self.headers.get("Authorization"), request_id)
                self._send(200, {"data": result})
            except CompanyReviewError as exc:
                self._error(exc.status, exc.code, exc.detail)
            except Exception:
                self._error(503, "COMPANY_REVIEW_ADMIN_UNAVAILABLE", "The private review request could not be read.")
            return

        if path == "/v1/admin/company-review/email-status":
            try:
                self._send(200, {"data": company_review_email_status(self.headers.get("Authorization"))})
            except CompanyReviewError as exc:
                self._error(exc.status, exc.code, exc.detail)
            except Exception:
                self._error(503, "EMAIL_STATUS_UNAVAILABLE", "Email service status could not be read.")
            return

        if path == "/v1/organization/domain-challenge":
            if not IDENTITY_CONTROL_ENABLED:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "Official organization registration is not activated on this deployment.")
                return
            if len(DOMAIN_CHALLENGE_SECRET) < 32:
                self._error(503, "DOMAIN_VERIFICATION_UNAVAILABLE", "Domain verification is not configured on this deployment.")
                return
            try:
                values = parse_qs(parsed.query, keep_blank_values=False)
                domain = normalize_domain(values.get("domain", [""])[0])
                challenge = issue_domain_challenge_token(
                    domain,
                    DOMAIN_CHALLENGE_SECRET,
                    ttl_seconds=DOMAIN_CHALLENGE_TTL_SECONDS,
                )
                self._send(200, {"data": {
                    "domain": challenge.domain,
                    "record_name": challenge.record_name,
                    "record_type": "TXT",
                    "record_value": challenge.record_value,
                    "challenge": challenge.challenge,
                    "challenge_digest": challenge.challenge_digest,
                }})
            except IdentityControlError as exc:
                self._error(400, "INVALID_DOMAIN", str(exc))
            return

        if path == "/v1/enrollment/config":
            try:
                _require_enabled()
                store, billing = _services()
                try:
                    price = _configured_price(billing)
                finally:
                    store.close()
                self._send(200, {"data": {
                    "enabled": True,
                    "mode": "evm-wallet-payment",
                    "plan_code": PLAN_CODE,
                    "price_id": PRICE_ID,
                    "network": price["network"],
                    "asset": price["asset_code"],
                    "asset_kind": price["asset_kind"],
                    "asset_decimals": price["asset_decimals"],
                    "amount": price["amount"],
                    "duration_seconds": price["duration_seconds"],
                    "verify_base_url": VERIFY_BASE_URL,
                }})
            except RuntimeError as exc:
                self._send(200, {"data": {"enabled": False, "mode": "activation-required", "reason": str(exc)}})
            except Exception as exc:
                self._error(503, "ENROLLMENT_UNAVAILABLE", str(exc))
            return
        self._error(404, "NOT_FOUND", "Enrollment endpoint does not exist.")

    def do_POST(self) -> None:
        if not self._require_allowed_origin():
            return
        path = urlparse(self.path).path.rstrip("/") or "/"
        if not self._limit():
            return
        company_review_routes = {
            "/v1/admin/email/test",
            "/v1/admin/company-review/request",
            "/v1/admin/company-review/resolve",
            "/v1/company-review/details",
            "/v1/company-review/send-code",
            "/v1/company-review/respond",
        }
        if path in company_review_routes:
            try:
                payload = _safe_json(_read_body(self))
                if path == "/v1/admin/email/test":
                    result = send_company_review_test_email(self.headers.get("Authorization"))
                elif path == "/v1/admin/company-review/request":
                    result = send_company_review_invitation(self.headers.get("Authorization"), payload)
                elif path == "/v1/admin/company-review/resolve":
                    result = resolve_company_review_request(self.headers.get("Authorization"), payload)
                elif path == "/v1/company-review/details":
                    result = get_company_review_details(payload)
                elif path == "/v1/company-review/send-code":
                    result = send_company_review_code(payload)
                else:
                    result = submit_company_review_response(payload)
                self._send(200, {"data": result})
            except CompanyReviewError as exc:
                self._error(exc.status, exc.code, exc.detail)
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except Exception:
                self._error(503, "COMPANY_REVIEW_UNAVAILABLE", "The company-review service could not complete the request.")
            return

        if path == "/v1/auth/wallet/challenge":
            try:
                _require_wallet_auth()
                payload = _safe_json(_read_body(self))
                wallet = validate_wallet_address(payload.get("wallet_address", ""))
                public_origin, public_domain = _expected_public_origin()
                issued = datetime.now(timezone.utc).replace(microsecond=0)
                expires = issued + timedelta(seconds=WALLET_CHALLENGE_TTL_SECONDS)
                nonce = secrets.token_hex(24)
                message = build_siwe_message(
                    domain=public_domain,
                    address=wallet,
                    uri=public_origin,
                    chain_id=EVM_CHAIN_ID,
                    nonce=nonce,
                    issued_at=_iso_z(issued),
                    expiration_time=_iso_z(expires),
                )
                challenge_id = str(uuid.uuid4())
                store = PostgreSQLNothingStore.from_environment()
                try:
                    store.create_auth_challenge(
                        challenge_id=challenge_id,
                        purpose="wallet_siwe",
                        nonce=nonce,
                        wallet_address=wallet,
                        domain=public_domain,
                        uri=public_origin,
                        chain_id=EVM_CHAIN_ID,
                        message_sha256=hashlib.sha256(message.encode("utf-8")).hexdigest(),
                        issued_at=_iso_z(issued),
                        expires_at=_iso_z(expires),
                        actor=ACTOR,
                    )
                finally:
                    store.close()
                self._send(200, {"data": {
                    "challenge_id": challenge_id,
                    "message": message,
                    "domain": public_domain,
                    "uri": public_origin,
                    "chain_id": EVM_CHAIN_ID,
                    "nonce": nonce,
                    "expires_at": _iso_z(expires),
                }})
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except RuntimeError as exc:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", str(exc))
            except StoreError:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "Authentication challenge storage is unavailable.")
            except Exception:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "The wallet authentication challenge could not be issued.")
            return

        if path == "/v1/auth/google/challenge":
            store = None
            try:
                _require_identity_control()
                if not GOOGLE_CLIENT_ID:
                    raise RuntimeError("Google authentication is not configured on this deployment")
                payload = _safe_json(_read_body(self))
                registration = RegistrationDraft.from_mapping(payload.get("registration", {}))
                requested_domain = normalize_domain(payload.get("requested_domain", ""))
                if requested_domain not in {normalize_domain(value) for value in registration.domains}:
                    raise EnrollmentValidationError("requested_domain must be one of the submitted official domains")
                public_origin, _ = _expected_public_origin()
                issued = datetime.now(timezone.utc).replace(microsecond=0)
                expires = issued + timedelta(seconds=WALLET_CHALLENGE_TTL_SECONDS)
                nonce = secrets.token_urlsafe(32)
                challenge_id = str(uuid.uuid4())
                binding = f"google_oidc|{challenge_id}|{registration.digest()}|{nonce}"
                message_sha256 = hashlib.sha256(binding.encode("utf-8")).hexdigest()
                store = PostgreSQLNothingStore.from_environment()
                store.create_auth_challenge(
                    challenge_id=challenge_id,
                    purpose="google_oidc",
                    nonce=nonce,
                    wallet_address=None,
                    domain=requested_domain,
                    uri=public_origin,
                    chain_id=EVM_CHAIN_ID,
                    message_sha256=message_sha256,
                    issued_at=_iso_z(issued),
                    expires_at=_iso_z(expires),
                    actor=ACTOR,
                )
                self._send(200, {"data": {
                    "challenge_id": challenge_id,
                    "nonce": nonce,
                    "expires_at": _iso_z(expires),
                    "domain": requested_domain,
                }})
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except RuntimeError as exc:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", str(exc))
            except StoreError:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "Authentication challenge storage is unavailable.")
            except Exception:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "The Google authentication challenge could not be issued.")
            finally:
                if store is not None:
                    store.close()
            return

        if path == "/v1/organization/google-authorize":
            store = None
            try:
                _require_identity_control()
                if not GOOGLE_CLIENT_ID:
                    raise RuntimeError("Google authentication is not configured on this deployment")
                payload = _safe_json(_read_body(self))
                id_token = str(payload.get("id_token", "")).strip()
                domain_token = str(payload.get("domain_challenge", "")).strip()
                registration = RegistrationDraft.from_mapping(payload.get("registration", {}))
                requested_domain = normalize_domain(payload.get("requested_domain", ""))
                if requested_domain not in {normalize_domain(value) for value in registration.domains}:
                    raise EnrollmentValidationError("requested_domain must be one of the submitted official domains")
                challenge_id = str(payload.get("google_challenge_id", "")).strip()
                if not id_token or not domain_token or not challenge_id:
                    raise EnrollmentValidationError("google_challenge_id, id_token and domain_challenge are required")
                store = PostgreSQLNothingStore.from_environment()
                challenge = store.get_auth_challenge(challenge_id)
                if (
                    challenge["purpose"] != "google_oidc"
                    or challenge["authorization_status"] != "PENDING"
                    or challenge["consumed_at"]
                ):
                    raise ConflictError("Google authentication challenge is not available")
                now = datetime.now(timezone.utc)
                expires = datetime.fromisoformat(str(challenge["expires_at"]).replace("Z", "+00:00"))
                if expires <= now:
                    raise ConflictError("Google authentication challenge has expired")
                expected_binding = hashlib.sha256(
                    f"google_oidc|{challenge['challenge_id']}|{registration.digest()}|{challenge['nonce']}".encode("utf-8")
                ).hexdigest()
                if expected_binding != str(challenge["message_sha256"]).lower():
                    raise IdentityControlError("Google authentication challenge is not bound to this registration")
                claims = verify_google_id_token(
                    id_token,
                    client_id=GOOGLE_CLIENT_ID,
                    expected_domain=requested_domain,
                    expected_nonce=str(challenge["nonce"]),
                )
                principal = verify_google_workspace_principal(
                    subject=str(claims["sub"]),
                    email=str(claims["email"]),
                    email_verified=bool(claims["email_verified"]),
                    hosted_domain=claims.get("hosted_domain"),
                    expected_domain=requested_domain,
                )
                domain_control_checked_at = _verify_domain_control_at(
                    requested_domain,
                    domain_token,
                )
                controlled = domain_control_checked_at is not None
                decision = evaluate_official_claim(
                    brand_name=registration.name,
                    requested_domain=requested_domain,
                    domain_controlled=controlled,
                    principal=principal,
                    website_url=registration.website or None,
                )
                if not decision.allowed:
                    self._send(403, {"data": {
                        "authorized": False,
                        "decision": {
                            "state": decision.state,
                            "reason": decision.reason,
                            "domain": decision.domain,
                            "authentication_method": decision.authentication_method,
                        },
                    }})
                    return

                if domain_control_checked_at is None:
                    raise ConflictError("domain control was not confirmed")
                authorized_at = datetime.now(timezone.utc).replace(microsecond=0)
                if expires <= authorized_at:
                    raise ConflictError("Google authentication challenge expired during domain verification")
                authorization = {
                    "registration_digest": registration.digest(),
                    "brand_name": registration.name,
                    "domain": requested_domain,
                    "website": registration.website,
                    "decision_state": decision.state,
                    "principal_method": principal.method,
                    "principal_id_sha256": _hash_identifier(principal.subject),
                    "authorization_method": "google_oidc+dns_txt",
                    "domain_control_checked_at": _iso_z(domain_control_checked_at),
                    "domain_control_challenge_digest": hashlib.sha256(
                        domain_token.encode("utf-8")
                    ).hexdigest(),
                    "authorized_at": _iso_z(authorized_at),
                }
                saved = store.authorize_google_challenge(
                    challenge["challenge_id"],
                    nonce=str(challenge["nonce"]),
                    message_sha256=str(challenge["message_sha256"]),
                    authorization=authorization,
                    now=_iso_z(authorized_at),
                    actor=ACTOR,
                )
                if not saved:
                    raise ConflictError("Google authorization could not be persisted")
                self._send(200, {"data": {
                    "authorized": True,
                    "authorization_challenge_id": challenge["challenge_id"],
                    "decision": {
                        "state": decision.state,
                        "reason": decision.reason,
                        "domain": decision.domain,
                        "authentication_method": decision.authentication_method,
                    },
                    "expires_at": _iso_z(expires),
                }})
            except IdentityControlError as exc:
                self._error(400, "IDENTITY_AUTHENTICATION_FAILED", str(exc))
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except (ConflictError, NotFoundError) as exc:
                self._error(409 if isinstance(exc, ConflictError) else 404, "IDENTITY_AUTHORIZATION_FAILED", str(exc))
            except RuntimeError as exc:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", str(exc))
            except StoreError:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "Identity authorization storage is unavailable.")
            except Exception:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "The Google organization authorization could not be completed.")
            finally:
                if store is not None:
                    store.close()
            return

        if path == "/v1/organization/wallet-authorize":
            store = None
            try:
                _require_wallet_auth()
                payload = _safe_json(_read_body(self))
                challenge_id = str(payload.get("challenge_id", "")).strip()
                message = str(payload.get("message", ""))
                signature = str(payload.get("signature", "")).strip()
                domain_token = str(payload.get("domain_challenge", "")).strip()
                registration = RegistrationDraft.from_mapping(payload.get("registration", {}))
                requested_domain = normalize_domain(payload.get("requested_domain", ""))
                if requested_domain not in {normalize_domain(value) for value in registration.domains}:
                    raise EnrollmentValidationError("requested_domain must be one of the submitted official domains")
                if not challenge_id or not message or not signature or not domain_token:
                    raise EnrollmentValidationError("challenge_id, message, signature and domain_challenge are required")

                store = PostgreSQLNothingStore.from_environment()
                challenge = store.get_auth_challenge(challenge_id)
                if challenge["purpose"] != "wallet_siwe" or challenge["authorization_status"] != "PENDING" or challenge["consumed_at"]:
                    raise ConflictError("authentication challenge is not available")
                now = datetime.now(timezone.utc)
                expires = datetime.fromisoformat(str(challenge["expires_at"]).replace("Z", "+00:00"))
                if expires <= now:
                    raise ConflictError("authentication challenge has expired")
                message_hash = hashlib.sha256(message.encode("utf-8")).hexdigest()
                if message_hash != challenge["message_sha256"]:
                    raise IdentityControlError("SIWE message does not match the server-issued challenge")
                principal = verify_siwe_signature(
                    message=message,
                    signature=signature,
                    expected_domain=str(challenge["domain"]),
                    expected_uri=str(challenge["uri"]),
                    expected_chain_id=int(challenge["chain_id"]),
                    expected_nonce=str(challenge["nonce"]),
                    now=now,
                )
                if str(principal.wallet_address or "").lower() != str(challenge["wallet_address"] or "").lower():
                    raise IdentityControlError("wallet signature does not match the challenged wallet")

                domain_control_checked_at = _verify_domain_control_at(
                    requested_domain,
                    domain_token,
                )
                controlled = domain_control_checked_at is not None
                decision = evaluate_official_claim(
                    brand_name=registration.name,
                    requested_domain=requested_domain,
                    domain_controlled=controlled,
                    principal=principal,
                    website_url=registration.website or None,
                )
                authorization_payload = {
                    "registration_digest": registration.digest(),
                    "brand_name": registration.name,
                    "domain": requested_domain,
                    "website": registration.website,
                    "decision_state": decision.state,
                    "principal_method": principal.method,
                    "principal_id_sha256": _hash_identifier(principal.subject),
                    "authorization_method": "wallet_siwe+dns_txt",
                    "domain_control_checked_at": (
                        _iso_z(domain_control_checked_at)
                        if domain_control_checked_at is not None
                        else None
                    ),
                    "domain_control_challenge_digest": hashlib.sha256(
                        domain_token.encode("utf-8")
                    ).hexdigest(),
                    "authorized_at": _iso_z(
                        datetime.now(timezone.utc).replace(microsecond=0)
                    ),
                }
                if decision.allowed:
                    authorized_at = _parse_aware_utc(
                        authorization_payload["authorized_at"], "authorized_at"
                    )
                    if domain_control_checked_at is None:
                        raise ConflictError("domain control was not confirmed")
                    if expires <= authorized_at:
                        raise ConflictError("wallet authentication challenge expired during domain verification")
                    saved = store.authorize_auth_challenge(
                        challenge_id,
                        nonce=str(challenge["nonce"]),
                        message_sha256=message_hash,
                        authorization=authorization_payload,
                        now=_iso_z(authorized_at),
                        actor=ACTOR,
                    )
                    if not saved:
                        raise ConflictError("official registration authorization was already consumed")
                    self._send(200, {"data": {
                        "authorized": True,
                        "challenge_id": challenge_id,
                        "decision": {
                            "state": decision.state,
                            "reason": decision.reason,
                            "domain": decision.domain,
                            "authentication_method": decision.authentication_method,
                        },
                        "expires_at": challenge["expires_at"],
                    }})
                else:
                    store.reject_auth_challenge(
                        challenge_id,
                        nonce=str(challenge["nonce"]),
                        message_sha256=message_hash,
                        decision=authorization_payload,
                        now=_iso_z(now),
                        actor=ACTOR,
                    )
                    self._send(403, {"data": {
                        "authorized": False,
                        "challenge_id": challenge_id,
                        "decision": {
                            "state": decision.state,
                            "reason": decision.reason,
                            "domain": decision.domain,
                            "authentication_method": decision.authentication_method,
                        },
                    }})
            except IdentityControlError as exc:
                self._error(400, "IDENTITY_AUTHENTICATION_FAILED", str(exc))
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except (ConflictError, NotFoundError) as exc:
                self._error(409 if isinstance(exc, ConflictError) else 404, "IDENTITY_AUTHORIZATION_FAILED", str(exc))
            except RuntimeError as exc:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", str(exc))
            except StoreError:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "Identity authorization storage is unavailable.")
            except Exception:
                self._error(503, "IDENTITY_CONTROL_UNAVAILABLE", "The official organization authorization could not be completed.")
            finally:
                if store is not None:
                    store.close()
            return

        if path == "/v1/organization/domain-verify":
            try:
                _require_identity_control()
                payload = _safe_json(_read_body(self))
                domain = normalize_domain(payload.get("domain", ""))
                token = str(payload.get("challenge", "")).strip()
                if len(DOMAIN_CHALLENGE_SECRET) < 32:
                    self._error(503, "DOMAIN_VERIFICATION_UNAVAILABLE", "Domain verification is not configured on this deployment.")
                    return
                if not verify_domain_challenge_token(token, domain, DOMAIN_CHALLENGE_SECRET):
                    self._send(400, {"data": {
                        "domain_controlled": False,
                        "reason": "The domain challenge is invalid or expired.",
                        "domain": domain,
                    }})
                    return
                controlled = _verify_domain_control(domain, token)
                challenge = build_domain_challenge(domain, challenge=token)
                self._send(200, {"data": {
                    "domain_controlled": controlled,
                    "domain": domain,
                    "record_name": challenge.record_name,
                    "method": "dns_txt",
                    "challenge_digest": challenge.challenge_digest,
                }})
            except IdentityControlError as exc:
                self._error(400, "INVALID_DOMAIN", str(exc))
            except EnrollmentValidationError as exc:
                self._error(400, "INVALID_REQUEST", str(exc))
            except RuntimeError as exc:
                self._error(503, "DOMAIN_VERIFICATION_UNAVAILABLE", str(exc))
            except Exception:
                self._error(503, "DOMAIN_VERIFICATION_UNAVAILABLE", "The domain verification service could not complete the DNS check.")
            return

        if path not in {"/v1/enrollment/quote", "/v1/enrollment/complete"}:
            self._error(404, "NOT_FOUND", "Enrollment endpoint does not exist.")
            return
        try:
            _require_enabled()
            payload = _safe_json(_read_body(self))
            registration = RegistrationDraft.from_mapping(payload.get("registration", {}))
            wallet = validate_wallet_address(payload.get("wallet_address", ""))
            if path == "/v1/enrollment/quote":
                chain_id = normalize_chain_id(payload.get("chain_id", ""))
                expected = hex(EVM_CHAIN_ID)
                if chain_id != expected.lower():
                    raise EnrollmentValidationError(f"switch wallet to chain {expected}")
                store, billing = _services()
                try:
                    price = _configured_price(billing)
                    if price["network"] != EVM_NETWORK or price["asset_kind"] != "native" or price["asset_code"] != "ETH" or price["routing_mode"] != "unique_destination":
                        raise RuntimeError("the configured enrollment price must be native ETH with an invoice-specific destination")
                    fingerprint = hashlib.sha256(
                        registration.canonical_json().encode("utf-8")
                    ).hexdigest()
                    idem = "enrollment-quote:" + hashlib.sha256(
                        (wallet + ":" + fingerprint + ":" + PRICE_ID).encode("utf-8")
                    ).hexdigest()
                    route_reference = hashlib.sha256(
                        (wallet + ":" + fingerprint + ":" + PRICE_ID + ":routing").encode("utf-8")
                    ).hexdigest()[:32]
                    invoice = billing.create_invoice(
                        customer_ref=_customer_ref(wallet),
                        plan_code=PLAN_CODE,
                        price_id=PRICE_ID,
                        client_idempotency_key=idem,
                        expires_at=__import__("datetime").datetime.now(__import__("datetime").timezone.utc) + __import__("datetime").timedelta(minutes=15),
                        actor=ACTOR,
                        client_request_fingerprint=fingerprint,
                        settlement_routing_mode="unique_destination",
                        settlement_routing_reference=route_reference,
                    )
                finally:
                    store.close()
                self._send(200, {"data": {
                    "invoice_id": invoice.invoice_id,
                    "network": invoice.network,
                    "asset": invoice.asset_code,
                    "asset_kind": invoice.asset_kind,
                    "amount_atomic": str(invoice.amount_atomic),
                    "asset_decimals": invoice.asset_decimals,
                    "amount_display": str(invoice.amount_atomic / (10 ** invoice.asset_decimals)),
                    "recipient": invoice.destination,
                    "chain_id": hex(EVM_CHAIN_ID),
                    "routing_reference": invoice.routing_reference,
                    "expires_at": invoice.expires_at.isoformat().replace("+00:00", "Z"),
                }})
                return

            authorization_challenge_id = str(payload.get("authorization_challenge_id", "")).strip() or None
            tx_hash = str(payload.get("tx_hash", "")).strip()
            invoice_id = str(payload.get("invoice_id", "")).strip()
            if not invoice_id or not tx_hash:
                raise EnrollmentValidationError("invoice_id and tx_hash are required")
            store, billing = _services()
            try:
                snapshot = billing.get_invoice(invoice_id=invoice_id, customer_ref=_customer_ref(wallet))
                invoice = PaymentInvoice(
                    invoice_id=invoice_id,
                    customer_ref=_customer_ref(wallet),
                    plan_code=snapshot["plan_code"],
                    asset_code=snapshot["asset_code"],
                    network=snapshot["network"],
                    asset_kind=snapshot["asset_kind"],
                    amount_atomic=int(snapshot["amount_atomic"]),
                    asset_decimals=int(snapshot["asset_decimals"]),
                    destination=snapshot["destination"],
                    expires_at=snapshot["expires_at"],
                    asset_contract=snapshot.get("asset_contract"),
                    routing_mode=snapshot["routing_mode"],
                    routing_reference=snapshot.get("routing_reference"),
                )
                if invoice.network != EVM_NETWORK or invoice.asset_kind != "native" or invoice.asset_code != "ETH":
                    raise EnrollmentValidationError("invoice is not a supported native ETH enrollment invoice")
                if invoice.expires_at <= __import__("datetime").datetime.now(__import__("datetime").timezone.utc):
                    raise ConflictError("invoice has expired")
                adapter = EvmJsonRpcAdapter(EVM_RPC_URL, network=EVM_NETWORK, expected_chain_id=EVM_CHAIN_ID)
                tx = adapter._rpc.call("eth_getTransactionByHash", [tx_hash])
                if not isinstance(tx, dict) or not isinstance(tx.get("from"), str):
                    raise ConflictError("transaction sender could not be verified")
                if tx["from"].lower() != wallet.lower():
                    raise ConflictError("transaction sender does not match connected wallet")
                observation = adapter.verify(tx_hash, invoice)
                settlement = billing.settle_observation(invoice_id=invoice_id, observation=observation, actor=ACTOR)
                if settlement["status"] not in {"paid", "overpaid"}:
                    raise ConflictError("payment is not finally settled")
                identity = _public_identity(
                    store,
                    billing,
                    invoice_id,
                    wallet,
                    registration,
                    authorization_challenge_id=authorization_challenge_id,
                )
            finally:
                store.close()
            verify_url = f"{VERIFY_BASE_URL}/verify.html?id={identity['nothing_id']}"
            self._send(200, {"data": {
                "identity": identity,
                "payment": settlement,
                "verify_url": verify_url,
                "hologram": {
                    "type": "web-badge",
                    "nothing_id": identity["nothing_id"],
                    "not_an_nft": True,
                },
            }})
        except EnrollmentValidationError as exc:
            self._error(400, "INVALID_REQUEST", str(exc))
        except (ConflictError, NotFoundError) as exc:
            self._error(409 if isinstance(exc, ConflictError) else 404, "ENROLLMENT_CONFLICT", str(exc))
        except RuntimeError as exc:
            self._error(503, "ENROLLMENT_DISABLED", str(exc))
        except StoreError:
            self._error(503, "ENROLLMENT_UNAVAILABLE", "Enrollment storage is temporarily unavailable.")
        except Exception:
            self._error(503, "ENROLLMENT_UNAVAILABLE", "The enrollment service could not complete the request.")


def build_server() -> ThreadingHTTPServer:
    return ThreadingHTTPServer((HOST, PORT), Handler)


if __name__ == "__main__":
    server = build_server()
    print(f"VERQIVIA enrollment gateway listening on http://{HOST}:{PORT}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
