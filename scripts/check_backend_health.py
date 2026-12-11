#!/usr/bin/env python3
"""Check VERQIVIA readiness with bounded retries for a Render Free cold start."""

from __future__ import annotations

import argparse
import json
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen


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


def check_readiness(
    origin: str,
    *,
    max_attempts: int = 18,
    interval_seconds: float = 8.0,
    timeout_seconds: float = 8.0,
    opener=None,
    sleep=None,
) -> tuple[bool, str, int]:
    """Call /readyz; retry temporary cold-start and database readiness failures."""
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
                "User-Agent": "VERQIVIA-HealthCheck/1.0",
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


def main() -> int:
    parser = argparse.ArgumentParser(description="Check VERQIVIA backend readiness.")
    parser.add_argument("--origin", default="", help="Bare HTTPS origin of the deployed enrollment gateway.")
    parser.add_argument("--attempts", type=int, default=18)
    parser.add_argument("--interval-seconds", type=float, default=8.0)
    args = parser.parse_args()

    try:
        ready, reason, attempts = check_readiness(
            args.origin,
            max_attempts=max(1, min(args.attempts, 30)),
            interval_seconds=max(0.0, min(args.interval_seconds, 30.0)),
        )
    except ValueError as exc:
        print(f"Configuration error: {exc}", file=sys.stderr)
        return 2

    if ready:
        print(f"VERQIVIA backend is ready; PostgreSQL is reachable (attempt {attempts}).")
        return 0

    print(
        f"VERQIVIA backend readiness failed after {attempts} attempts ({reason}).",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
