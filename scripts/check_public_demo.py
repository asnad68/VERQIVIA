#!/usr/bin/env python3
"""Post-deployment smoke checks for the public VERQIVIA Pages demo.

This checks asset availability and verifies the published synthetic Ed25519
proof against its exact resource and issuer registry. It is not a security
audit, does not validate the truth of claims, and says nothing about PQC.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.nothing_proof import ProofError, verify_envelope  # noqa: E402

DEFAULT_BASE_URL = "https://asnad68.github.io/VERQIVIA/"
DEMO_ID = "NTH-000001"
ASSET_PATHS = (
    "verify.html?id=NTH-000001",
    "assets/app.js",
    "data/demo-bundle.json",
    "data/demo-proof.json",
    "data/demo-issuer-registry.json",
    "data/portable-profile-demo.json",
    ".well-known/verqivia.json",
)


class SmokeCheckError(RuntimeError):
    """Raised when a source fixture or published demo check fails."""


def _read_local_json(relative_path: str) -> dict[str, Any]:
    path = ROOT / "site" / relative_path
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SmokeCheckError(f"Cannot load local JSON fixture {path}: {exc}") from exc
    if not isinstance(value, dict):
        raise SmokeCheckError(f"Expected a JSON object in {path}")
    return value


def validate_demo_payloads(
    bundle: dict[str, Any],
    proof: dict[str, Any],
    registry: dict[str, Any],
    profile: dict[str, Any],
    discovery: dict[str, Any],
) -> dict[str, Any]:
    """Cross-check IDs, profile references, resource binding and real signature."""
    if bundle.get("demo") is not True:
        raise SmokeCheckError("Demo bundle must explicitly be marked synthetic/demo.")
    identities = bundle.get("identities")
    if not isinstance(identities, list):
        raise SmokeCheckError("Demo bundle identities must be an array.")
    matches = [
        item for item in identities
        if isinstance(item, dict) and item.get("nothing_id") == DEMO_ID
    ]
    if len(matches) != 1:
        raise SmokeCheckError(f"Expected exactly one {DEMO_ID} identity in demo bundle.")
    identity = matches[0]

    if proof.get("resource_type") != "identity" or proof.get("resource_id") != DEMO_ID:
        raise SmokeCheckError("Published proof must bind to the expected demo identity.")
    issuer = proof.get("issuer")
    if not isinstance(issuer, dict):
        raise SmokeCheckError("Published proof has no issuer reference.")
    if registry.get("registry_id") != "NOTHING-ISSUER-REGISTRY":
        raise SmokeCheckError("Unexpected demo issuer-registry identifier.")
    if registry.get("version") != proof.get("version"):
        raise SmokeCheckError("Proof and issuer registry versions do not match.")

    try:
        result = verify_envelope(proof, identity, registry)
    except (ProofError, TypeError, ValueError, KeyError) as exc:
        raise SmokeCheckError(f"Demo proof verification raised an error: {exc}") from exc
    if result.get("valid") is not True:
        raise SmokeCheckError(
            "Published Ed25519 demo proof failed cryptographic verification: "
            + str(result.get("reason", "no reason returned"))
        )
    checks = result.get("checks", {})
    required_checks = ("structure", "resource_hash", "issuer_key", "signature")
    failed = [name for name in required_checks if checks.get(name) is not True]
    if failed:
        raise SmokeCheckError("Proof verifier did not pass checks: " + ", ".join(failed))

    if profile.get("profile_type") != "VERQIVIA-PORTABLE-VERIFICATION-PROFILE":
        raise SmokeCheckError("Portable profile has an unexpected profile_type.")
    if profile.get("verqivia_id") != DEMO_ID:
        raise SmokeCheckError("Portable profile references a different VERQIVIA ID.")
    profile_proofs = profile.get("proofs")
    if not isinstance(profile_proofs, list):
        raise SmokeCheckError("Portable profile proofs must be an array.")
    matching = [
        item for item in profile_proofs
        if isinstance(item, dict) and item.get("envelope_id") == proof.get("envelope_id")
    ]
    if len(matching) != 1:
        raise SmokeCheckError("Portable profile must reference exactly one published proof.")
    profile_proof = matching[0]
    if profile_proof.get("resource_hash") != proof.get("resource_hash"):
        raise SmokeCheckError("Portable profile hash differs from the signed envelope.")
    advertised = profile_proof.get("verification", {})
    if advertised.get("valid") is not True or advertised.get("state") != "VALID":
        raise SmokeCheckError("Portable profile does not advertise a valid proof.")
    proof_url = profile_proof.get("url")
    if not isinstance(proof_url, str) or not proof_url.rstrip("/").endswith("/data/demo-proof.json"):
        raise SmokeCheckError("Portable profile points to an unexpected proof URL.")

    if discovery.get("document_type") != "VERQIVIA-DISCOVERY":
        raise SmokeCheckError("Unexpected well-known discovery document type.")
    if discovery.get("verqivia_id") != DEMO_ID or discovery.get("synthetic") is not True:
        raise SmokeCheckError("Discovery document must point to the synthetic demo ID.")
    verify_url = discovery.get("verify_url")
    if not isinstance(verify_url, str) or not verify_url.endswith("/verify.html?id=" + DEMO_ID):
        raise SmokeCheckError("Discovery document has an invalid Verify Web URL.")

    return {
        "identity": DEMO_ID,
        "envelope_id": proof.get("envelope_id"),
        "issuer_id": issuer.get("issuer_id"),
        "key_id": issuer.get("key_id"),
        "proof_checks": {name: checks.get(name) for name in required_checks},
    }


def _fetch_text(url: str, attempts: int, delay_seconds: float) -> str:
    last_error: Exception | None = None
    for attempt in range(attempts):
        try:
            # Use a unique query so a stale CDN-cached 404 does not mask a fresh deploy.
            parts = urlsplit(url)
            query = parse_qsl(parts.query, keep_blank_values=True)
            query.append(("_verqivia_smoke", str(time.time_ns())))
            fresh_url = urlunsplit(
                (parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment)
            )
            request = Request(
                fresh_url,
                headers={
                    "Accept": "text/html,application/javascript,application/json,*/*",
                    "Cache-Control": "no-cache, no-store",
                    "Pragma": "no-cache",
                    "User-Agent": "VERQIVIA-Pages-Smoke-Check/1.0",
                },
            )
            with urlopen(request, timeout=15) as response:
                if response.status < 200 or response.status >= 300:
                    raise SmokeCheckError(f"HTTP {response.status} for {url}")
                return response.read().decode("utf-8")
        except (HTTPError, URLError, TimeoutError, UnicodeDecodeError, SmokeCheckError) as exc:
            last_error = exc
            if attempt + 1 < attempts:
                time.sleep(delay_seconds)
    raise SmokeCheckError(f"Failed to fetch {url} after {attempts} attempts: {last_error}")


def run_public_smoke(base_url: str) -> dict[str, Any]:
    base = base_url.rstrip("/") + "/"
    attempts = max(1, int(os.environ.get("VERQIVIA_SMOKE_ATTEMPTS", "5")))
    delay_seconds = max(0.0, float(os.environ.get("VERQIVIA_SMOKE_DELAY_SECONDS", "3")))

    fetched: dict[str, str] = {}
    for path in ASSET_PATHS:
        fetched[path] = _fetch_text(urljoin(base, path), attempts, delay_seconds)
        print(f"PASS asset: {path}")

    try:
        json_payloads = {
            "bundle": json.loads(fetched["data/demo-bundle.json"]),
            "proof": json.loads(fetched["data/demo-proof.json"]),
            "registry": json.loads(fetched["data/demo-issuer-registry.json"]),
            "profile": json.loads(fetched["data/portable-profile-demo.json"]),
            "discovery": json.loads(fetched[".well-known/verqivia.json"]),
        }
    except json.JSONDecodeError as exc:
        raise SmokeCheckError(f"A public JSON asset is malformed: {exc}") from exc

    if 'data-page="verify"' not in fetched["verify.html?id=NTH-000001"]:
        raise SmokeCheckError("Public Verify Web page did not return the expected page.")
    app_js = fetched["assets/app.js"]
    if "./data/demo-proof.json" not in app_js or "./data/demo-issuer-registry.json" not in app_js:
        raise SmokeCheckError("Published app.js does not reference the required proof assets.")
    print("PASS Verify Web shell and asset references")

    report = validate_demo_payloads(**json_payloads)
    print("PASS actual Ed25519 signature, resource hash, issuer/key and profile bindings")
    return report


def validate_local_fixtures() -> dict[str, Any]:
    payloads = {
        "bundle": _read_local_json("data/demo-bundle.json"),
        "proof": _read_local_json("data/demo-proof.json"),
        "registry": _read_local_json("data/demo-issuer-registry.json"),
        "profile": _read_local_json("data/portable-profile-demo.json"),
        "discovery": _read_local_json(".well-known/verqivia.json"),
    }
    return validate_demo_payloads(**payloads)


def main() -> int:
    base_url = os.environ.get("VERQIVIA_PAGES_URL", DEFAULT_BASE_URL).strip()
    if not base_url.startswith(("https://", "http://")):
        print("FAIL VERQIVIA_PAGES_URL must be an absolute HTTP(S) URL.", file=sys.stderr)
        return 2
    try:
        report = run_public_smoke(base_url)
    except SmokeCheckError as exc:
        print(f"FAIL public demo smoke check: {exc}", file=sys.stderr)
        return 1
    print("PASS published synthetic demo proof: " + json.dumps(report, sort_keys=True))
    print("NOTE: this is a demo/deployment integrity check, not a production or PQC certification.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
