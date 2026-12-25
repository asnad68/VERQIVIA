#!/usr/bin/env python3
"""Check VERQIVIA Worker readiness and the canonical synthetic identity profile."""

from __future__ import annotations

import argparse
import json
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

DEMO_ID = "NTH-000001"
PROFILE_TYPE = "VERQIVIA-PORTABLE-VERIFICATION-PROFILE"


def normalize_origin(value: str) -> str:
    """Accept only a bare HTTPS origin; never accept credentials or URL paths."""
    raw = str(value or "").strip()
    if not raw:
        raise ValueError("API origin is required")

    try:
        parsed = urlsplit(raw)
        port = parsed.port
    except ValueError as exc:
        raise ValueError("API origin is malformed") from exc

    if (
        parsed.scheme.lower() != "https"
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("API origin must be a bare HTTPS origin without credentials, path, query, or fragment")

    host = parsed.hostname.lower()
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    netloc = host
    if port is not None:
        netloc = f"{netloc}:{port}"
    return f"https://{netloc}"


def response_is_ready(status_code: int, payload: object) -> tuple[bool, str]:
    if not 200 <= status_code < 300:
        return False, f"HTTP_{status_code}"
    if not isinstance(payload, dict):
        return False, "INVALID_JSON_SHAPE"
    if payload.get("status") != "ready":
        return False, "API_NOT_READY"
    if payload.get("database") is not True:
        return False, "DATABASE_NOT_READY"
    return True, "READY"


def response_is_demo_profile(status_code: int, payload: object) -> tuple[bool, str]:
    """Require the exact expected synthetic record, not just an HTTP 200."""
    if not 200 <= status_code < 300:
        return False, f"PROFILE_HTTP_{status_code}"
    if not isinstance(payload, dict):
        return False, "PROFILE_INVALID_JSON_SHAPE"
    profile = payload.get("data")
    if not isinstance(profile, dict):
        return False, "PROFILE_MISSING_DATA"
    if profile.get("verqivia_id") != DEMO_ID:
        return False, "PROFILE_ID_MISMATCH"
    if profile.get("profile_type") != PROFILE_TYPE:
        return False, "PROFILE_TYPE_MISMATCH"
    return True, "PROFILE_OK"


def check_readiness(
    origin: str,
    *,
    max_attempts: int = 3,
    interval_seconds: float = 5.0,
    timeout_seconds: float = 8.0,
    opener=None,
    sleep=None,
) -> tuple[bool, str, int]:
    """Check /readyz with bounded retries for a transient provider/network issue."""
    normalized_origin = normalize_origin(origin)
    endpoint = normalized_origin + "/readyz"
    open_url = opener or urlopen
    wait = sleep or time.sleep
    last_reason = "NO_RESPONSE"

    for attempt in range(1, max_attempts + 1):
        request = Request(
            endpoint,
            headers={
                "Accept": "application/json",
                "User-Agent": "VERQIVIA-HealthCheck/2.0",
            },
            method="GET",
        )
        try:
            with open_url(request, timeout=timeout_seconds) as response:
                status_code = int(getattr(response, "status", response.getcode()))
                raw_body = response.read(65536)
            try:
                payload = json.loads(raw_body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                payload = None
            ready, reason = response_is_ready(status_code, payload)
            if ready:
                return True, "READY", attempt
            last_reason = reason
        except HTTPError as exc:
            last_reason = f"HTTP_{exc.code}"
        except (URLError, TimeoutError, OSError):
            last_reason = "NETWORK_OR_STARTUP_ERROR"

        if attempt < max_attempts:
            wait(interval_seconds)

    return False, last_reason, max_attempts


def check_demo_profile(
    origin: str,
    *,
    timeout_seconds: float = 8.0,
    opener=None,
) -> tuple[bool, str]:
    """Read the fixed synthetic profile and validate its identifier/type."""
    normalized_origin = normalize_origin(origin)
    endpoint = f"{normalized_origin}/v1/identity/{DEMO_ID}/profile"
    open_url = opener or urlopen
    request = Request(
        endpoint,
        headers={
            "Accept": "application/json",
            "Cache-Control": "no-store",
            "User-Agent": "VERQIVIA-HealthCheck/2.0",
        },
        method="GET",
    )
    try:
        with open_url(request, timeout=timeout_seconds) as response:
            status_code = int(getattr(response, "status", response.getcode()))
            raw_body = response.read(131072)
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return False, "PROFILE_INVALID_JSON"
        return response_is_demo_profile(status_code, payload)
    except HTTPError as exc:
        return False, f"PROFILE_HTTP_{exc.code}"
    except (URLError, TimeoutError, OSError):
        return False, "PROFILE_NETWORK_ERROR"


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Check the deployed VERQIVIA API readiness and synthetic demo profile."
    )
    parser.add_argument(
        "--origin",
        default="https://verqivia-company-review.asnad-jajarm.workers.dev",
        help="Bare HTTPS origin of the deployed VERQIVIA Worker API.",
    )
    parser.add_argument("--attempts", type=int, default=3)
    parser.add_argument("--interval-seconds", type=float, default=5.0)
    args = parser.parse_args()

    try:
        origin = normalize_origin(args.origin)
        ready, ready_reason, attempts = check_readiness(
            origin,
            max_attempts=max(1, min(args.attempts, 10)),
            interval_seconds=max(0.0, min(args.interval_seconds, 15.0)),
        )
        profile_ok, profile_reason = check_demo_profile(origin)
    except ValueError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        return 2

    if ready and profile_ok:
        print(
            "VERQIVIA Worker is ready and the expected synthetic identity profile is readable "
            f"(readiness attempt {attempts})."
        )
        return 0

    failures = []
    if not ready:
        failures.append(f"readiness={ready_reason} after {attempts} attempt(s)")
    if not profile_ok:
        failures.append(f"synthetic_profile={profile_reason}")
    print("VERQIVIA health check failed: " + "; ".join(failures), file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
