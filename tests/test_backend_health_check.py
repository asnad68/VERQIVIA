from __future__ import annotations

import json
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from io import BytesIO

from scripts.check_backend_health import (
    check_demo_profile,
    check_readiness,
    normalize_origin,
    response_is_demo_profile,
    response_is_ready,
)


class FakeResponse:
    def __init__(self, status: int, payload: object):
        self.status = status
        self._body = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def read(self, size: int = -1):
        return self._body[:size]

    def getcode(self):
        return self.status


class BackendHealthCheckTests(unittest.TestCase):
    def test_normalize_bare_https_origin(self):
        self.assertEqual(normalize_origin("https://example.onrender.com/"), "https://example.onrender.com")

    def test_reject_http_and_paths(self):
        for value in (
            "http://example.onrender.com",
            "https://example.onrender.com/api",
            "https://user:pass@example.onrender.com",
            "https://example.onrender.com?token=secret",
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    normalize_origin(value)

    def test_readiness_requires_database(self):
        self.assertEqual(response_is_ready(200, {"status": "ready", "database": True}), (True, "READY"))
        self.assertEqual(response_is_ready(200, {"status": "ready", "database": False}), (False, "DATABASE_NOT_READY"))
        self.assertEqual(response_is_ready(503, {"status": "ready", "database": True}), (False, "HTTP_503"))

    def test_demo_profile_requires_exact_synthetic_identity(self):
        good = {
            "data": {
                "verqivia_id": "NTH-000001",
                "profile_type": "VERQIVIA-PORTABLE-VERIFICATION-PROFILE",
            }
        }
        self.assertEqual(response_is_demo_profile(200, good), (True, "PROFILE_OK"))
        self.assertEqual(
            response_is_demo_profile(200, {"data": {**good["data"], "verqivia_id": "NTH-999999"}}),
            (False, "PROFILE_ID_MISMATCH"),
        )
        self.assertEqual(response_is_demo_profile(200, {"data": {}}), (False, "PROFILE_ID_MISMATCH"))
        self.assertEqual(response_is_demo_profile(503, good), (False, "PROFILE_HTTP_503"))

    def test_demo_profile_check_uses_fixed_read_only_route(self):
        seen = {}

        def opener(request, timeout):
            seen["url"] = request.full_url
            seen["method"] = request.get_method()
            seen["cache_control"] = request.get_header("Cache-control")
            return FakeResponse(200, {
                "data": {
                    "verqivia_id": "NTH-000001",
                    "profile_type": "VERQIVIA-PORTABLE-VERIFICATION-PROFILE",
                }
            })

        result = check_demo_profile("https://example.workers.dev", opener=opener)
        self.assertEqual(result, (True, "PROFILE_OK"))
        self.assertEqual(seen["url"], "https://example.workers.dev/v1/identity/NTH-000001/profile")
        self.assertEqual(seen["method"], "GET")
        self.assertEqual(seen["cache_control"], "no-store")

    def test_demo_profile_check_rejects_malformed_origin_before_request(self):
        with self.assertRaises(ValueError):
            check_demo_profile("http://example.workers.dev")

    def test_retries_transient_http_error_then_succeeds(self):
        calls = {"count": 0}

        def opener(request, timeout):
            calls["count"] += 1
            if calls["count"] == 1:
                raise HTTPError(request.full_url, 503, "starting", hdrs=None, fp=BytesIO(b""))
            return FakeResponse(200, {"status": "ready", "database": True})

        ready, reason, attempts = check_readiness(
            "https://example.onrender.com",
            max_attempts=3,
            interval_seconds=0,
            opener=opener,
            sleep=lambda _: None,
        )
        self.assertTrue(ready)
        self.assertEqual(reason, "READY")
        self.assertEqual(attempts, 2)


if __name__ == "__main__":
    unittest.main()
