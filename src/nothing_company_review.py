"""Secure company-review email operations for VERQIVIA.

Email keys stay server-side. A received company review is kept unverified until
an operator independently validates the sender's authority.
"""
from __future__ import annotations

import hashlib
import html
import hmac
import json
import os
import re
import secrets
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from email.utils import parseaddr
from typing import Any
from urllib.parse import urlparse

from src.nothing_postgres import PostgreSQLNothingStore


class CompanyReviewError(Exception):
    def __init__(self, status: int, code: str, detail: str) -> None:
        super().__init__(detail)
        self.status, self.code, self.detail = status, code, detail


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _text(value: Any, field: str, maximum: int, minimum: int = 1) -> str:
    if not isinstance(value, str):
        raise CompanyReviewError(400, "INVALID_REQUEST", f"{field} must be text.")
    value = value.strip()
    if not minimum <= len(value) <= maximum:
        raise CompanyReviewError(400, "INVALID_REQUEST", f"{field} must contain {minimum} to {maximum} characters.")
    if any(ord(char) < 32 and char not in "\t\n\r" for char in value):
        raise CompanyReviewError(400, "INVALID_REQUEST", f"{field} contains unsupported control characters.")
    return value


def _domain(value: Any) -> str:
    result = _text(value, "organization_domain", 253).lower().rstrip(".")
    if any(ch in result for ch in "@/ :"):
        raise CompanyReviewError(400, "INVALID_DOMAIN", "A plain company domain is required.")
    try:
        result = result.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise CompanyReviewError(400, "INVALID_DOMAIN", "The company domain is invalid.") from exc
    if len(result.split(".")) < 2 or not re.fullmatch(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", result):
        raise CompanyReviewError(400, "INVALID_DOMAIN", "The company domain is invalid.")
    return result


def _email(value: Any, expected_domain: str | None = None) -> str:
    address = _text(value, "email address", 254).lower()
    if address.count("@") != 1 or any(ch.isspace() for ch in address):
        raise CompanyReviewError(400, "INVALID_EMAIL", "A valid email address is required.")
    local, domain_part = address.rsplit("@", 1)
    if not local or len(local) > 64 or not re.fullmatch(r"[a-z0-9.!#$%&'*+/=?^_{|}~-]+", local):
        raise CompanyReviewError(400, "INVALID_EMAIL", "A valid email address is required.")
    normalized_domain = _domain(domain_part)
    if expected_domain and normalized_domain != expected_domain:
        raise CompanyReviewError(400, "EMAIL_DOMAIN_MISMATCH", "Use an email address at the exact organization domain listed in this invitation.")
    return f"{local}@{normalized_domain}"


def _admin(authorization: str | None) -> None:
    expected = os.getenv("NOTHING_COMPANY_REVIEW_ADMIN_TOKEN", "").strip()
    if len(expected) < 32:
        raise CompanyReviewError(503, "ADMIN_CONTROL_NOT_CONFIGURED", "Server-side admin access is not configured.")
    supplied = (authorization or "").strip()
    if not supplied.startswith("Bearer ") or not hmac.compare_digest(supplied[7:].strip(), expected):
        raise CompanyReviewError(403, "ADMIN_AUTH_FAILED", "Admin authorization failed.")


def _email_config(live: bool = False) -> tuple[str, str]:
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    sender = os.getenv("NOTHING_EMAIL_FROM", "").strip()
    if not api_key or not sender or "\n" in sender or "\r" in sender or len(sender) > 254:
        raise CompanyReviewError(503, "EMAIL_NOT_CONFIGURED", "Email delivery is not configured on this deployment.")
    if live:
        if os.getenv("NOTHING_COMPANY_REVIEW_ENABLED", "false").lower() not in {"1", "true", "yes"}:
            raise CompanyReviewError(503, "COMPANY_REVIEW_DISABLED", "Company-review email requests are disabled.")
        sender_domain = _domain(os.getenv("NOTHING_COMPANY_REVIEW_SENDER_DOMAIN", ""))
        _display_name, from_address = parseaddr(sender)
        try:
            normalized_from = _email(from_address, sender_domain)
        except CompanyReviewError as exc:
            raise CompanyReviewError(503, "SENDER_DOMAIN_NOT_CONFIGURED", "The sender address must match the configured review-mail domain.") from exc
        if normalized_from.split("@", 1)[1] != sender_domain:
            raise CompanyReviewError(503, "SENDER_DOMAIN_NOT_CONFIGURED", "The sender address must match the configured review-mail domain.")
        origin = urlparse(os.getenv("NOTHING_PUBLIC_SITE_ORIGIN", "").strip())
        if origin.scheme != "https" or not origin.netloc:
            raise CompanyReviewError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public HTTPS site origin is not configured.")
    return api_key, sender


def _send_email(to: str, subject: str, text_body: str, html_body: str) -> str:
    api_key, sender = _email_config()
    payload = json.dumps({
        "from": sender, "to": [to], "subject": subject,
        "text": text_body, "html": html_body,
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        "https://api.resend.com/emails", data=payload,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": "VERQIVIA-CompanyReview/1.0",
        }, method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=12) as response:
            status = int(getattr(response, "status", 200))
            raw = response.read(65536).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        raise CompanyReviewError(502, "EMAIL_PROVIDER_REJECTED", "The email provider rejected the message.") from exc
    except Exception as exc:
        raise CompanyReviewError(502, "EMAIL_PROVIDER_UNAVAILABLE", "The email provider could not be reached.") from exc
    if not 200 <= status < 300:
        raise CompanyReviewError(502, "EMAIL_PROVIDER_REJECTED", "The email provider rejected the message.")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise CompanyReviewError(502, "EMAIL_PROVIDER_INVALID_RESPONSE", "The email provider returned an invalid response.") from exc
    message_id = data.get("id") if isinstance(data, dict) else None
    if not isinstance(message_id, str) or not message_id.strip() or len(message_id) > 200:
        raise CompanyReviewError(502, "EMAIL_PROVIDER_INVALID_RESPONSE", "The email provider did not return a message ID.")
    return message_id.strip()


def email_status(authorization: str | None) -> dict[str, Any]:
    _admin(authorization)
    configured = bool(os.getenv("RESEND_API_KEY", "").strip() and os.getenv("NOTHING_EMAIL_FROM", "").strip())
    return {
        "configured": configured,
        "provider": "resend" if configured else None,
        "test_recipient_configured": bool(os.getenv("NOTHING_EMAIL_TEST_RECIPIENT", "").strip()),
        "company_review_enabled": os.getenv("NOTHING_COMPANY_REVIEW_ENABLED", "false").lower() in {"1", "true", "yes"},
        "sender_domain_configured": bool(os.getenv("NOTHING_COMPANY_REVIEW_SENDER_DOMAIN", "").strip()),
        "note": "Configuration status only; a successful test email is required to verify delivery.",
    }


def send_test_email(authorization: str | None) -> dict[str, Any]:
    _admin(authorization)
    recipient = _email(os.getenv("NOTHING_EMAIL_TEST_RECIPIENT", ""))
    stamp = _iso(_now())
    message_id = _send_email(
        recipient, "VERQIVIA email delivery test",
        "This is a test from the VERQIVIA backend.\n"
        f"Test time: {stamp}\n"
        "No company was contacted and no verification status was changed.",
        "<p>This is a test from the VERQIVIA backend.</p><p>Test time: "
        + html.escape(stamp)
        + "</p><p>No company was contacted and no verification status was changed.</p>",
    )
    return {"status": "accepted_by_provider", "message_id": message_id, "recipient": recipient, "tested_at": stamp}


def _db():
    return PostgreSQLNothingStore.from_environment()


def _event(connection: Any, request_id: str, event_type: str, payload: dict[str, Any] | None = None) -> None:
    connection.execute(
        "INSERT INTO company_confirmation_events(request_id,event_type,payload_json) VALUES (%s,%s,%s::jsonb)",
        (request_id, event_type, json.dumps(payload or {}, ensure_ascii=False, sort_keys=True)),
    )


def _get_request(connection: Any, request_id: str, token: str, *, for_update: bool = False) -> dict[str, Any]:
    try:
        normalized = str(uuid.UUID(request_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise CompanyReviewError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found or is no longer available.") from exc
    token = _text(token, "invitation token", 128)
    query = "SELECT * FROM company_confirmation_requests WHERE request_id=%s"
    if for_update:
        query += " FOR UPDATE"
    row = connection.execute(query, (normalized,)).fetchone()
    if not row or not hmac.compare_digest(str(row["token_sha256"]), hashlib.sha256(token.encode()).hexdigest()):
        raise CompanyReviewError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found or is no longer available.")
    claims_value = row["claims_json"] if isinstance(row["claims_json"], list) else json.loads(row["claims_json"])
    canonical_claims = json.dumps(claims_value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    actual_claims_hash = hashlib.sha256(canonical_claims.encode()).hexdigest()
    if not hmac.compare_digest(str(row["claims_sha256"]), actual_claims_hash):
        raise CompanyReviewError(409, "CLAIMS_INTEGRITY_FAILED", "The invitation claim set failed its integrity check.")
    if row["expires_at"] <= _now():
        raise CompanyReviewError(410, "REVIEW_REQUEST_EXPIRED", "This review invitation has expired.")
    if row["status"] not in {"SENT", "RESPONSE_RECEIVED_UNVERIFIED"}:
        raise CompanyReviewError(409, "REVIEW_REQUEST_UNAVAILABLE", "This review invitation is not available for a new response.")
    return row


def send_company_review_invitation(authorization: str | None, payload: dict[str, Any]) -> dict[str, Any]:
    _admin(authorization)
    _email_config(live=True)
    organization = _text(payload.get("organization"), "organization", 180)
    domain = _domain(payload.get("organization_domain"))
    recipient = _email(payload.get("recipient_email"), domain)
    record_id = _text(payload.get("record_id"), "record_id", 64)
    record_url = _text(payload.get("record_url"), "record_url", 700)
    origin = os.getenv("NOTHING_PUBLIC_SITE_ORIGIN", "").strip().rstrip("/")
    if urlparse(record_url).scheme != "https" or urlparse(record_url).netloc != urlparse(origin).netloc:
        raise CompanyReviewError(400, "INVALID_RECORD_URL", "The record URL must be an HTTPS URL on the configured VERQIVIA public site.")
    source_claims = payload.get("claims")
    if not isinstance(source_claims, list) or not 1 <= len(source_claims) <= 20:
        raise CompanyReviewError(400, "INVALID_CLAIMS", "Provide between 1 and 20 specific claims for review.")
    claims: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in source_claims:
        if not isinstance(item, dict):
            raise CompanyReviewError(400, "INVALID_CLAIMS", "Each claim must be an object.")
        claim_id = _text(item.get("claim_id"), "claim_id", 64)
        if not re.fullmatch(r"[A-Za-z0-9._:-]+", claim_id) or claim_id in seen:
            raise CompanyReviewError(400, "INVALID_CLAIMS", "Claim IDs must be unique and use letters, numbers, dots, underscores, colons, or hyphens.")
        seen.add(claim_id)
        statement = _text(item.get("statement"), "claim statement", 1200)
        sources = item.get("source_urls", [])
        if not isinstance(sources, list) or len(sources) > 10:
            raise CompanyReviewError(400, "INVALID_CLAIMS", "Each claim may list up to 10 public source URLs.")
        clean_sources = []
        for source in sources:
            source = _text(source, "source URL", 700)
            parsed = urlparse(source)
            if parsed.scheme != "https" or not parsed.netloc:
                raise CompanyReviewError(400, "INVALID_CLAIMS", "Evidence links must use HTTPS.")
            clean_sources.append(source)
        claims.append({"claim_id": claim_id, "statement": statement, "source_urls": clean_sources})
    claims_json = json.dumps(claims, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    claims_hash = hashlib.sha256(claims_json.encode()).hexdigest()
    request_id = str(uuid.uuid4())
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode()).hexdigest()
    created = _now()
    expires = created + timedelta(days=14)
    review_url = f"{origin}/company-review.html#request_id={request_id}&token={token}"
    plain_claims = "\n".join(f"- {claim['claim_id']}: {claim['statement']}" for claim in claims)
    text_body = (
        f"Hello {organization} team,\n\n"
        "VERQIVIA invites an authorized representative to review the specific public-source claims below.\n"
        "This is not a request to endorse VERQIVIA. You may confirm individual claims, request corrections, or mark them unable to confirm.\n\n"
        f"Record: {record_url}\nClaims:\n{plain_claims}\n\n"
        f"Open the secure review page: {review_url}\n\n"
        "The invitation expires in 14 days. Your response stays unverified until the sender's identity and authority are independently reviewed.\n"
        "VERQIVIA — independent public-source verification research"
    )
    html_claims = "".join(
        "<li><strong>" + html.escape(c["claim_id"]) + "</strong>: " + html.escape(c["statement"])
        + ("<br>Sources: " + " · ".join('<a href="' + html.escape(s, quote=True) + '">' + html.escape(s) + "</a>" for s in c["source_urls"]) if c["source_urls"] else "")
        + "</li>" for c in claims
    )
    html_body = (
        "<p>Hello " + html.escape(organization) + " team,</p>"
        "<p>VERQIVIA invites an authorized representative to review the specific public-source claims below. "
        "This is not a request to endorse VERQIVIA. You may confirm individual claims, request corrections, or mark them unable to confirm.</p>"
        '<p><a href="' + html.escape(record_url, quote=True) + '">Open the public record</a></p>'
        "<ul>" + html_claims + "</ul>"
        '<p><a href="' + html.escape(review_url, quote=True) + '">Open secure claim review</a></p>'
        "<p>The invitation expires in 14 days. Your response stays unverified until the sender's identity and authority are independently reviewed.</p>"
        "<p>VERQIVIA — independent public-source verification research</p>"
    )
    store = _db()
    try:
        with store._pool.connection() as connection:
            with connection.transaction():
                duplicate = connection.execute(
                    """
                    SELECT request_id FROM company_confirmation_requests
                    WHERE organization_domain=%s AND recipient_email=%s AND record_id=%s
                      AND claims_sha256=%s AND status IN ('QUEUED','SENT','RESPONSE_RECEIVED_UNVERIFIED')
                      AND expires_at>NOW() LIMIT 1
                    """, (domain, recipient, record_id, claims_hash),
                ).fetchone()
                if duplicate:
                    raise CompanyReviewError(409, "DUPLICATE_REVIEW_REQUEST", "An active invitation already exists for these claims and this recipient.")
                connection.execute(
                    """
                    INSERT INTO company_confirmation_requests(
                        request_id,organization_name,organization_domain,recipient_email,record_id,
                        record_url,claims_json,claims_sha256,token_sha256,status,created_at,expires_at
                    ) VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s,'QUEUED',%s,%s)
                    """, (request_id, organization, domain, recipient, record_id, record_url,
                          claims_json, claims_hash, token_hash, created, expires),
                )
                _event(connection, request_id, "QUEUED", {"claim_count": len(claims), "recipient_domain": domain})
        try:
            message_id = _send_email(
                recipient, f"Request to review specific public-source claims about {organization}", text_body, html_body
            )
        except CompanyReviewError as exc:
            with store._pool.connection() as connection:
                with connection.transaction():
                    connection.execute("UPDATE company_confirmation_requests SET status='DELIVERY_FAILED',last_error_code=%s WHERE request_id=%s", (exc.code, request_id))
                    _event(connection, request_id, "DELIVERY_FAILED", {"error_code": exc.code})
            raise
        with store._pool.connection() as connection:
            with connection.transaction():
                connection.execute("UPDATE company_confirmation_requests SET status='SENT',provider_message_id=%s,sent_at=NOW() WHERE request_id=%s", (message_id, request_id))
                _event(connection, request_id, "SENT", {"provider_message_id": message_id})
    finally:
        store.close()
    return {
        "request_id": request_id, "status": "SENT", "recipient": recipient,
        "organization": organization, "claim_count": len(claims),
        "expires_at": _iso(expires), "provider_message_id": message_id,
        "note": "SENT means the email provider accepted the message; it does not prove delivery, review, company confirmation, or endorsement.",
    }


def get_company_review_details(payload: dict[str, Any]) -> dict[str, Any]:
    request_id = _text(payload.get("request_id"), "request_id", 64)
    token = _text(payload.get("token"), "invitation token", 128)
    store = _db()
    try:
        with store._pool.connection() as connection:
            row = _get_request(connection, request_id, token)
            claims = row["claims_json"]
            if isinstance(claims, str):
                claims = json.loads(claims)
            return {
                "request_id": str(row["request_id"]), "organization": row["organization_name"],
                "organization_domain": row["organization_domain"], "record_id": row["record_id"],
                "record_url": row["record_url"], "claims": claims, "expires_at": _iso(row["expires_at"]),
                "status": row["status"],
                "scope_notice": "This review concerns only the listed claims. It is not an endorsement of VERQIVIA and remains unverified until independently reviewed.",
            }
    finally:
        store.close()


def send_company_review_code(payload: dict[str, Any]) -> dict[str, Any]:
    request_id = _text(payload.get("request_id"), "request_id", 64)
    token = _text(payload.get("token"), "invitation token", 128)
    store = _db()
    try:
        with store._pool.connection() as connection:
            with connection.transaction():
                row = _get_request(connection, request_id, token, for_update=True)
                if row["status"] != "SENT":
                    raise CompanyReviewError(409, "REVIEW_REQUEST_UNAVAILABLE", "A response has already been submitted for this invitation.")
                recipient = _email(payload.get("reviewer_email"), row["organization_domain"])
                count = int(row["otp_send_count"] or 0)
                if count >= 3:
                    raise CompanyReviewError(429, "CODE_SEND_LIMIT", "This invitation reached the maximum number of verification-code emails.")
                previous = row["otp_sent_at"]
                if previous and previous > _now() - timedelta(seconds=60):
                    raise CompanyReviewError(429, "CODE_SEND_COOLDOWN", "Wait at least 60 seconds before requesting another code.")
                secret = os.getenv("NOTHING_COMPANY_REVIEW_SECRET", "").strip()
                if len(secret) < 32:
                    raise CompanyReviewError(503, "REVIEW_SECRET_NOT_CONFIGURED", "Company-review security is not configured.")
                code = f"{secrets.randbelow(100_000_000):08d}"
                code_hash = hashlib.sha256(f"{request_id}:{code}:{secret}".encode()).hexdigest()
                expires = _now() + timedelta(minutes=10)
                email_hash = hashlib.sha256(recipient.encode()).hexdigest()
                connection.execute(
                    """
                    UPDATE company_confirmation_requests SET otp_hash=%s,otp_expires_at=%s,
                      otp_sent_at=NOW(),otp_send_count=otp_send_count+1,otp_attempts=0,
                      reviewer_email_hash=%s WHERE request_id=%s
                    """, (code_hash, expires, email_hash, row["request_id"]),
                )
                _event(connection, str(row["request_id"]), "REVIEW_CODE_QUEUED", {"reviewer_email_hash": email_hash})
        try:
            _send_email(
                recipient, "Your VERQIVIA company-review access code",
                f"Your one-time VERQIVIA review code is {code}. It expires in 10 minutes. Do not share it. This code does not confirm any claim.",
                "<p>Your one-time VERQIVIA review code is:</p><p style='font-size:24px;font-weight:bold;letter-spacing:4px'>"
                + code + "</p><p>It expires in 10 minutes. Do not share it. This code does not confirm any claim.</p>",
            )
        except CompanyReviewError:
            with store._pool.connection() as connection:
                with connection.transaction():
                    connection.execute("UPDATE company_confirmation_requests SET otp_hash=NULL,otp_expires_at=NULL WHERE request_id=%s", (request_id,))
            raise
    finally:
        store.close()
    return {
        "status": "code_sent", "expires_at": _iso(expires),
        "note": "The code proves access to an organization-domain mailbox only; it does not prove the reviewer's authority.",
    }


def submit_company_review_response(payload: dict[str, Any]) -> dict[str, Any]:
    request_id = _text(payload.get("request_id"), "request_id", 64)
    token = _text(payload.get("token"), "invitation token", 128)
    code = _text(payload.get("code"), "verification code", 8)
    if not re.fullmatch(r"\d{8}", code):
        raise CompanyReviewError(400, "INVALID_CODE", "Enter the 8-digit verification code.")
    name = _text(payload.get("reviewer_name"), "reviewer name", 120)
    role = _text(payload.get("reviewer_role"), "reviewer role", 120)
    authority = payload.get("authority_declared") is True
    input_responses = payload.get("responses")
    if not isinstance(input_responses, list) or not 1 <= len(input_responses) <= 20:
        raise CompanyReviewError(400, "INVALID_RESPONSES", "Review at least one claim.")
    store = _db()
    try:
        with store._pool.connection() as connection:
            invalid_code = False
            with connection.transaction():
                row = _get_request(connection, request_id, token, for_update=True)
                if row["status"] != "SENT":
                    raise CompanyReviewError(409, "RESPONSE_ALREADY_SUBMITTED", "A response has already been submitted for this invitation.")
                if not row["otp_hash"] or not row["otp_expires_at"] or row["otp_expires_at"] <= _now():
                    raise CompanyReviewError(410, "CODE_EXPIRED", "The verification code is missing or expired. Request a new one.")
                attempts = int(row["otp_attempts"] or 0)
                if attempts >= 5:
                    raise CompanyReviewError(429, "CODE_ATTEMPTS_EXHAUSTED", "Too many incorrect verification-code attempts.")
                secret = os.getenv("NOTHING_COMPANY_REVIEW_SECRET", "").strip()
                code_hash = hashlib.sha256(f"{request_id}:{code}:{secret}".encode()).hexdigest()
                if not hmac.compare_digest(str(row["otp_hash"]), code_hash):
                    connection.execute(
                        "UPDATE company_confirmation_requests SET otp_attempts=otp_attempts+1 WHERE request_id=%s",
                        (row["request_id"],),
                    )
                    _event(connection, str(row["request_id"]), "REVIEW_CODE_REJECTED", {"attempt": attempts + 1})
                    invalid_code = True
                else:
                    claims = row["claims_json"] if isinstance(row["claims_json"], list) else json.loads(row["claims_json"])
                    known_ids = {claim["claim_id"] for claim in claims}
                    seen: set[str] = set()
                    responses: list[dict[str, str]] = []
                    for item in input_responses:
                        if not isinstance(item, dict):
                            raise CompanyReviewError(400, "INVALID_RESPONSES", "Each claim response must be an object.")
                        claim_id = _text(item.get("claim_id"), "claim_id", 64)
                        if claim_id not in known_ids or claim_id in seen:
                            raise CompanyReviewError(400, "INVALID_RESPONSES", "Responses must reference unique claims in this invitation.")
                        seen.add(claim_id)
                        decision = item.get("decision")
                        if decision not in {"confirm", "correction", "unable"}:
                            raise CompanyReviewError(400, "INVALID_RESPONSES", "Choose confirm, correction, or unable for each claim.")
                        correction = _text(item.get("correction"), "proposed correction", 1200) if decision == "correction" else ""
                        responses.append({"claim_id": claim_id, "decision": decision, "correction": correction})
                    if any(item["decision"] in {"confirm", "correction"} for item in responses) and not authority:
                        raise CompanyReviewError(400, "AUTHORITY_DECLARATION_REQUIRED", "Confirm the representative-authority statement before confirming or correcting claims.")
                    response_doc = {
                        "reviewer_name": name,
                        "reviewer_role": role,
                        "authority_declared": authority,
                        "reviewer_email_hash": row["reviewer_email_hash"],
                        "responses": responses,
                    }
                    connection.execute(
                        """
                        UPDATE company_confirmation_requests SET status='RESPONSE_RECEIVED_UNVERIFIED',
                          response_json=%s::jsonb,response_at=NOW(),otp_hash=NULL,otp_expires_at=NULL
                        WHERE request_id=%s
                        """,
                        (json.dumps(response_doc, ensure_ascii=False, sort_keys=True), row["request_id"]),
                    )
                    _event(connection, str(row["request_id"]), "RESPONSE_RECEIVED_UNVERIFIED", {
                        "confirm_count": sum(item["decision"] == "confirm" for item in responses),
                        "correction_count": sum(item["decision"] == "correction" for item in responses),
                        "unable_count": sum(item["decision"] == "unable" for item in responses),
                        "authority_declared": authority,
                    })
            if invalid_code:
                # The increment and audit event have committed before returning an error.
                raise CompanyReviewError(400, "INVALID_CODE", "The verification code is incorrect.")
    finally:
        store.close()
    return {
        "status": "RESPONSE_RECEIVED_UNVERIFIED",
        "message": "Your response was recorded. VERQIVIA must independently verify the sender's authority before publishing a company-confirmed status.",
    }


def _json_field(row: dict[str, Any], key: str, default: Any) -> Any:
    value = row.get(key)
    if value is None:
        return default
    return json.loads(value) if isinstance(value, str) else value


def list_admin_company_review_requests(authorization: str | None, status: str = "RESPONSE_RECEIVED_UNVERIFIED") -> dict[str, Any]:
    _admin(authorization)
    allowed = {
        "QUEUED", "SENT", "DELIVERY_FAILED", "RESPONSE_RECEIVED_UNVERIFIED",
        "COMPANY_CONFIRMED", "DECLINED", "EXPIRED", "REVOKED",
    }
    selected = _text(status, "status", 40)
    if selected not in allowed:
        raise CompanyReviewError(400, "INVALID_STATUS", "The requested status filter is not supported.")
    store = _db()
    try:
        with store._pool.connection() as connection:
            rows = connection.execute(
                """
                SELECT request_id, organization_name, organization_domain, recipient_email,
                       record_id, status, created_at, sent_at, response_at, resolved_at,
                       expires_at, confirmation_expires_at
                FROM company_confirmation_requests
                WHERE status=%s
                ORDER BY created_at DESC
                LIMIT 100
                """,
                (selected,),
            ).fetchall()
        return {
            "status_filter": selected,
            "count": len(rows),
            "requests": [
                {
                    "request_id": str(row["request_id"]),
                    "organization": row["organization_name"],
                    "organization_domain": row["organization_domain"],
                    "recipient_email": row["recipient_email"],
                    "record_id": row["record_id"],
                    "status": row["status"],
                    "created_at": _iso(row["created_at"]),
                    "sent_at": _iso(row["sent_at"]) if row["sent_at"] else None,
                    "response_at": _iso(row["response_at"]) if row["response_at"] else None,
                    "resolved_at": _iso(row["resolved_at"]) if row["resolved_at"] else None,
                    "expires_at": _iso(row["expires_at"]),
                    "confirmation_expires_at": _iso(row["confirmation_expires_at"]) if row["confirmation_expires_at"] else None,
                }
                for row in rows
            ],
        }
    finally:
        store.close()


def get_admin_company_review_request(authorization: str | None, request_id: str) -> dict[str, Any]:
    _admin(authorization)
    request_id = _text(request_id, "request_id", 64)
    try:
        request_id = str(uuid.UUID(request_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise CompanyReviewError(400, "INVALID_REQUEST_ID", "The request ID is invalid.") from exc
    store = _db()
    try:
        with store._pool.connection() as connection:
            row = connection.execute(
                "SELECT * FROM company_confirmation_requests WHERE request_id=%s",
                (request_id,),
            ).fetchone()
            if not row:
                raise CompanyReviewError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found.")
            events = connection.execute(
                """
                SELECT event_id,event_type,payload_json,occurred_at
                FROM company_confirmation_events
                WHERE request_id=%s
                ORDER BY occurred_at,event_id
                """,
                (request_id,),
            ).fetchall()
            return {
                "request_id": str(row["request_id"]),
                "organization": row["organization_name"],
                "organization_domain": row["organization_domain"],
                "recipient_email": row["recipient_email"],
                "record_id": row["record_id"],
                "record_url": row["record_url"],
                "claims": _json_field(row, "claims_json", []),
                "claims_sha256": row["claims_sha256"],
                "status": row["status"],
                "created_at": _iso(row["created_at"]),
                "sent_at": _iso(row["sent_at"]) if row["sent_at"] else None,
                "response_at": _iso(row["response_at"]) if row["response_at"] else None,
                "expires_at": _iso(row["expires_at"]),
                "confirmation_expires_at": _iso(row["confirmation_expires_at"]) if row["confirmation_expires_at"] else None,
                "response": _json_field(row, "response_json", None),
                "resolution": _json_field(row, "admin_resolution_json", None),
                "events": [
                    {
                        "event_id": int(event["event_id"]),
                        "type": event["event_type"],
                        "payload": _json_field(event, "payload_json", {}),
                        "occurred_at": _iso(event["occurred_at"]),
                    }
                    for event in events
                ],
                "warning": "A self-declaration and control of an organization-domain mailbox are not proof of legal authority. Independently validate the representative and the scope before resolving a request.",
            }
    finally:
        store.close()


def resolve_company_review_request(authorization: str | None, payload: dict[str, Any]) -> dict[str, Any]:
    _admin(authorization)
    request_id = _text(payload.get("request_id"), "request_id", 64)
    try:
        request_id = str(uuid.UUID(request_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise CompanyReviewError(400, "INVALID_REQUEST_ID", "The request ID is invalid.") from exc
    decision = payload.get("decision")
    if decision not in {"confirm", "decline", "revoke"}:
        raise CompanyReviewError(400, "INVALID_DECISION", "Choose confirm, decline, or revoke.")
    review_note = _text(payload.get("review_note"), "review note", 1200, minimum=20)
    evidence_url = payload.get("authority_evidence_url", "")
    if evidence_url:
        evidence_url = _text(evidence_url, "authority evidence URL", 700)
        parsed = urlparse(evidence_url)
        if parsed.scheme != "https" or not parsed.netloc:
            raise CompanyReviewError(400, "INVALID_EVIDENCE_URL", "The authority evidence link must use HTTPS.")
    confirmed_claim_ids = payload.get("confirmed_claim_ids", [])
    if decision == "confirm":
        if not isinstance(confirmed_claim_ids, list) or not 1 <= len(confirmed_claim_ids) <= 20:
            raise CompanyReviewError(400, "INVALID_CONFIRMED_CLAIMS", "Choose at least one specific claim to confirm.")
        if not evidence_url:
            raise CompanyReviewError(400, "AUTHORITY_EVIDENCE_REQUIRED", "Provide a public HTTPS evidence link supporting the reviewer's identity or authority.")
        if any(not isinstance(claim_id, str) for claim_id in confirmed_claim_ids):
            raise CompanyReviewError(400, "INVALID_CONFIRMED_CLAIMS", "Confirmed claim IDs must be text.")
        if len(set(confirmed_claim_ids)) != len(confirmed_claim_ids):
            raise CompanyReviewError(400, "INVALID_CONFIRMED_CLAIMS", "Confirmed claim IDs must be unique.")
        for claim_id in confirmed_claim_ids:
            _text(claim_id, "confirmed claim ID", 64)
    else:
        if confirmed_claim_ids not in ([], None):
            raise CompanyReviewError(400, "INVALID_CONFIRMED_CLAIMS", "Only the confirm decision may include confirmed claim IDs.")
        confirmed_claim_ids = []
    supplied_token = (authorization or "")[7:].strip()
    operator_hash = hashlib.sha256(supplied_token.encode("utf-8")).hexdigest()
    now = _now()
    store = _db()
    try:
        with store._pool.connection() as connection:
            with connection.transaction():
                row = connection.execute(
                    "SELECT * FROM company_confirmation_requests WHERE request_id=%s FOR UPDATE",
                    (request_id,),
                ).fetchone()
                if not row:
                    raise CompanyReviewError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found.")
                current_status = row["status"]
                if decision == "revoke":
                    if current_status != "COMPANY_CONFIRMED":
                        raise CompanyReviewError(409, "NOT_CONFIRMED", "Only an active company-confirmed request can be revoked.")
                    old_resolution = _json_field(row, "admin_resolution_json", {})
                    resolution = {
                        **old_resolution,
                        "revoked_at": _iso(now),
                        "revocation_note": review_note,
                        "revoked_by_hash": operator_hash,
                    }
                    connection.execute(
                        """
                        UPDATE company_confirmation_requests
                        SET status='REVOKED',admin_resolution_json=%s::jsonb,resolved_at=%s,
                            confirmation_expires_at=%s
                        WHERE request_id=%s
                        """,
                        (json.dumps(resolution, ensure_ascii=False, sort_keys=True), now, now, request_id),
                    )
                    _event(connection, request_id, "REVOKED", {"operator_hash": operator_hash})
                    result_status = "REVOKED"
                    final_claim_ids: list[str] = list(old_resolution.get("confirmed_claim_ids", []))
                else:
                    if current_status != "RESPONSE_RECEIVED_UNVERIFIED":
                        raise CompanyReviewError(409, "RESPONSE_NOT_PENDING", "Only a received but unverified response can be confirmed or declined.")
                    response = _json_field(row, "response_json", {})
                    answers = response.get("responses", []) if isinstance(response, dict) else []
                    answer_map = {
                        answer.get("claim_id"): answer.get("decision")
                        for answer in answers if isinstance(answer, dict)
                    }
                    claims = _json_field(row, "claims_json", [])
                    valid_ids = {claim.get("claim_id") for claim in claims if isinstance(claim, dict)}
                    if decision == "confirm":
                        invalid = [item for item in confirmed_claim_ids if item not in valid_ids or answer_map.get(item) != "confirm"]
                        if invalid:
                            raise CompanyReviewError(
                                400, "CLAIM_NOT_CONFIRMED_BY_REVIEWER",
                                "Only claims explicitly marked 'confirm as written' by the reviewer may be published as company-confirmed.",
                            )
                    resolution = {
                        "decision": decision,
                        "confirmed_claim_ids": confirmed_claim_ids,
                        "authority_evidence_url": evidence_url or None,
                        "review_method": "manual_operator_review",
                        "review_note": review_note,
                        "resolved_at": _iso(now),
                        "operator_hash": operator_hash,
                    }
                    expires = now + timedelta(days=90) if decision == "confirm" else None
                    result_status = "COMPANY_CONFIRMED" if decision == "confirm" else "DECLINED"
                    connection.execute(
                        """
                        UPDATE company_confirmation_requests
                        SET status=%s,admin_resolution_json=%s::jsonb,resolved_at=%s,
                            confirmation_expires_at=%s
                        WHERE request_id=%s
                        """,
                        (result_status, json.dumps(resolution, ensure_ascii=False, sort_keys=True), now, expires, request_id),
                    )
                    _event(connection, request_id, result_status, {
                        "confirmed_claim_ids": confirmed_claim_ids,
                        "authority_evidence_url": evidence_url or None,
                        "operator_hash": operator_hash,
                    })
                    final_claim_ids = list(confirmed_claim_ids)
    finally:
        store.close()
    return {
        "request_id": request_id,
        "status": result_status,
        "confirmed_claim_ids": final_claim_ids,
        "confirmation_expires_at": _iso(now + timedelta(days=90)) if result_status == "COMPANY_CONFIRMED" else None,
        "note": "The public status is scoped to the listed claims only. It is not a general endorsement of VERQIVIA.",
    }


def get_public_company_review_status(record_id: str) -> dict[str, Any]:
    record_id = _text(record_id, "record_id", 64)
    if not re.fullmatch(r"[A-Za-z0-9._:-]+", record_id):
        raise CompanyReviewError(400, "INVALID_RECORD_ID", "The record ID is invalid.")
    store = _db()
    try:
        with store._pool.connection() as connection:
            resolved = connection.execute(
                """
                SELECT * FROM company_confirmation_requests
                WHERE record_id=%s AND status IN ('COMPANY_CONFIRMED','REVOKED')
                ORDER BY resolved_at DESC NULLS LAST,created_at DESC
                LIMIT 1
                """,
                (record_id,),
            ).fetchone()
            if resolved:
                status = resolved["status"]
                resolution = _json_field(resolved, "admin_resolution_json", {}) or {}
                claims = _json_field(resolved, "claims_json", [])
                confirmed_ids = set(resolution.get("confirmed_claim_ids", []))
                if status == "COMPANY_CONFIRMED" and resolved["confirmation_expires_at"] <= _now():
                    status = "EXPIRED"
                confirmed_claims = [
                    {"claim_id": claim["claim_id"], "statement": claim["statement"]}
                    for claim in claims
                    if status == "COMPANY_CONFIRMED"
                    and isinstance(claim, dict)
                    and claim.get("claim_id") in confirmed_ids
                ]
                return {
                    "record_id": record_id,
                    "organization": resolved["organization_name"],
                    "status": status,
                    "confirmed_claims": confirmed_claims if status in {"COMPANY_CONFIRMED", "EXPIRED", "REVOKED"} else [],
                    "authority_evidence_url": resolution.get("authority_evidence_url"),
                    "review_method": resolution.get("review_method", "manual_operator_review"),
                    "confirmed_at": resolution.get("resolved_at"),
                    "expires_at": _iso(resolved["confirmation_expires_at"]) if resolved["confirmation_expires_at"] else None,
                    "message": (
                        "Only these specific claims were reviewed. This is not a general endorsement of VERQIVIA."
                        if status == "COMPANY_CONFIRMED"
                        else "No active company-confirmed status is currently in force for this record."
                    ),
                }
            latest = connection.execute(
                """
                SELECT organization_name,status,created_at,sent_at,response_at,expires_at
                FROM company_confirmation_requests
                WHERE record_id=%s
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (record_id,),
            ).fetchone()
            if not latest:
                return {"record_id": record_id, "status": "NOT_REQUESTED", "confirmed_claims": []}
            public_status = {
                "QUEUED": "REQUEST_QUEUED",
                "SENT": "REQUEST_SENT",
                "DELIVERY_FAILED": "DELIVERY_FAILED",
                "RESPONSE_RECEIVED_UNVERIFIED": "RESPONSE_RECEIVED_UNVERIFIED",
                "DECLINED": "DECLINED",
                "EXPIRED": "EXPIRED",
                "REVOKED": "REVOKED",
                "COMPANY_CONFIRMED": "COMPANY_CONFIRMED",
            }.get(latest["status"], "AWAITING_COMPANY_CONFIRMATION")
            return {
                "record_id": record_id,
                "organization": latest["organization_name"],
                "status": public_status,
                "confirmed_claims": [],
                "message": "A request being sent or a response being received does not mean the organization has confirmed the claims.",
            }
    finally:
        store.close()
