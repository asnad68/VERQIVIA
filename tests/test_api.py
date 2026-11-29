import http.client
import json
import threading
import unittest
import tempfile
import shutil
from pathlib import Path
from unittest.mock import patch

from src.nothing_api import AuthConfigurationError, build_server
from src.nothing_store import FilesystemNothingStore


class ReferenceApiHttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = build_server("127.0.0.1", 0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.host, cls.port = cls.server.server_address

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def request(
        self,
        path: str,
        headers: dict[str, str] | None = None,
        method: str = "GET",
    ):
        connection = http.client.HTTPConnection(self.host, self.port, timeout=5)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            body = response.read()
            return response, body
        finally:
            connection.close()

    def test_rate_limiter_bounds_unique_key_memory(self) -> None:
        from src.nothing_api import RateLimiter

        limiter = RateLimiter(60, 2, max_keys=2)
        self.assertTrue(limiter.allow("a", now=0))
        self.assertTrue(limiter.allow("b", now=0))
        self.assertFalse(limiter.allow("c", now=0))
        self.assertTrue(limiter.allow("c", now=61))
        self.assertEqual(len(limiter._windows), 1)

    def test_identity_endpoint_returns_resolved_graph(self) -> None:
        response, body = self.request("/v1/identity/NTH-000001")
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Content-Type"), "application/json; charset=utf-8")
        self.assertEqual(response.getheader("X-NOTHING-Protocol-Version"), "0.1")
        self.assertTrue(response.getheader("ETag"))
        self.assertTrue(response.getheader("Last-Modified"))

        payload = json.loads(body)
        self.assertEqual(payload["data"]["id"], "NTH-000001")
        claim = payload["data"]["claims"][0]
        self.assertEqual(claim["id"], "CLM-000001")
        self.assertEqual(claim["current_verification"]["event_id"], "VER-000001")
        self.assertEqual(claim["validity"]["state"], "NOT_TIME_BOUNDED")
        self.assertEqual(
            claim["current_verification"]["procedure"]["id"],
            "NOTHING-BASIC-SOURCE-CHECK",
        )
        self.assertTrue(
            payload["data"]["cryptographic_proofs"][0]["verification"]["valid"]
        )

    def test_time_bounded_identity_and_profile_responses_are_not_cached(self) -> None:
        repository_root = Path(__file__).resolve().parents[1]

        with tempfile.TemporaryDirectory() as temporary_directory:
            data_root = Path(temporary_directory)
            examples_root = data_root / "examples"
            examples_root.mkdir()
            for filename in ("EVD-000001.json", "VER-000001.json"):
                shutil.copy2(repository_root / "examples" / filename, examples_root / filename)

            identity = json.loads(
                (repository_root / "examples" / "NTH-000001.json").read_text(encoding="utf-8")
            )
            identity["claims"][0]["valid_from"] = "2026-01-01T00:00:00Z"
            identity["claims"][0]["valid_until"] = "2099-01-01T00:00:00Z"
            (examples_root / "NTH-000001.json").write_text(
                json.dumps(identity, ensure_ascii=False, sort_keys=True),
                encoding="utf-8",
            )

            procedures_root = data_root / "procedures"
            procedures_root.mkdir()
            shutil.copy2(
                repository_root / "procedures" / "registry.json",
                procedures_root / "registry.json",
            )

            store = FilesystemNothingStore(data_root)
            server = build_server("127.0.0.1", 0, store=store)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()

            def request(path: str, headers: dict[str, str] | None = None):
                connection = http.client.HTTPConnection(*server.server_address, timeout=5)
                try:
                    connection.request("GET", path, headers=headers or {})
                    response = connection.getresponse()
                    return response, response.read()
                finally:
                    connection.close()

            try:
                identity_response, identity_body = request("/v1/identity/NTH-000001")
                self.assertEqual(identity_response.status, 200)
                self.assertEqual(identity_response.getheader("Cache-Control"), "no-store")
                identity_etag = identity_response.getheader("ETag")
                self.assertTrue(identity_etag)
                self.assertEqual(
                    json.loads(identity_body)["data"]["claims"][0]["validity"]["state"],
                    "CURRENT",
                )

                conditional_response, conditional_body = request(
                    "/v1/identity/NTH-000001",
                    {"If-None-Match": identity_etag},
                )
                self.assertEqual(conditional_response.status, 304)
                self.assertEqual(conditional_response.getheader("Cache-Control"), "no-store")
                self.assertEqual(conditional_body, b"")

                profile_response, profile_body = request(
                    "/v1/identity/NTH-000001/profile"
                )
                self.assertEqual(profile_response.status, 200)
                self.assertEqual(profile_response.getheader("Cache-Control"), "no-store")
                self.assertEqual(
                    json.loads(profile_body)["data"]["claims"][0]["validity"]["state"],
                    "CURRENT",
                )
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=5)
                store.close()

    def test_identity_invalid_id_returns_problem_json(self) -> None:
        response, body = self.request("/v1/identity/not-an-id")
        self.assertEqual(response.status, 400)
        self.assertEqual(response.getheader("Content-Type"), "application/problem+json; charset=utf-8")
        payload = json.loads(body)
        self.assertEqual(payload["code"], "INVALID_ID")
        self.assertEqual(payload["status"], 400)

    def test_identity_missing_record_returns_404(self) -> None:
        response, body = self.request("/v1/identity/NTH-999999")
        self.assertEqual(response.status, 404)
        payload = json.loads(body)
        self.assertEqual(payload["code"], "NOT_FOUND")
        self.assertEqual(payload["status"], 404)

    def test_proof_endpoint_returns_verifiable_envelope(self) -> None:
        response, body = self.request("/v1/proofs/CRD-000001")
        self.assertEqual(response.status, 200)
        payload = json.loads(body)
        self.assertEqual(payload["data"]["envelope"]["envelope_id"], "CRD-000001")
        self.assertTrue(payload["data"]["verification"]["valid"])
        self.assertEqual(
            payload["data"]["verification"]["resource_hash"],
            payload["data"]["envelope"]["resource_hash"],
        )

    def test_proof_invalid_id_returns_problem_json(self) -> None:
        response, body = self.request("/v1/proofs/not-a-proof")
        self.assertEqual(response.status, 400)
        self.assertEqual(json.loads(body)["code"], "INVALID_ID")

    def test_portable_profile_endpoint_exposes_proof_reference(self) -> None:
        response, body = self.request(
            "/v1/identity/NTH-000001/profile"
        )
        self.assertEqual(response.status, 200)
        payload = json.loads(body)
        profile = payload["data"]
        self.assertEqual(
            profile["profile_type"],
            "VERQIVIA-PORTABLE-VERIFICATION-PROFILE",
        )
        self.assertEqual(
            profile["proofs"][0]["envelope_id"],
            "CRD-000001",
        )
        self.assertTrue(profile["proofs"][0]["verification"]["valid"])
        self.assertEqual(
            profile["proofs"][0]["url"],
            "/v1/proofs/CRD-000001",
        )

    def test_identity_verification_history_endpoint_returns_full_event_timeline(self) -> None:
        response, body = self.request(
            "/v1/identity/NTH-000001/verification-events"
        )
        self.assertEqual(response.status, 200)
        self.assertTrue(response.getheader("ETag"))
        payload = json.loads(body)
        self.assertEqual(payload["data"]["nothing_id"], "NTH-000001")
        self.assertEqual(
            [event["id"] for event in payload["data"]["events"]],
            ["VER-000001"],
        )

    def test_evidence_event_and_procedure_endpoints(self) -> None:
        paths = (
            "/v1/evidence/EVD-000001",
            "/v1/verification-events/VER-000001",
            "/v1/procedures/NOTHING-BASIC-SOURCE-CHECK/0.1",
        )
        for path in paths:
            with self.subTest(path=path):
                response, body = self.request(path)
                self.assertEqual(response.status, 200)
                self.assertEqual(response.getheader("Content-Type"), "application/json; charset=utf-8")
                self.assertEqual(json.loads(body)["meta"]["protocol_version"], "0.1")

    def test_etag_conditional_request_returns_304(self) -> None:
        first_response, first_body = self.request("/v1/identity/NTH-000001")
        self.assertEqual(first_response.status, 200)
        etag = first_response.getheader("ETag")
        self.assertTrue(etag)

        second_response, second_body = self.request(
            "/v1/identity/NTH-000001",
            headers={"If-None-Match": etag},
        )
        self.assertEqual(second_response.status, 304)
        self.assertEqual(second_response.getheader("ETag"), etag)
        self.assertEqual(second_body, b"")

    def test_write_methods_are_rejected(self) -> None:
        for method in ("POST", "PUT", "PATCH", "DELETE"):
            with self.subTest(method=method):
                response, body = self.request("/v1/identity/NTH-000001", method=method)
                self.assertEqual(response.status, 405)
                self.assertEqual(response.getheader("Allow"), "GET, OPTIONS")
                self.assertEqual(body, b"")

    def test_options_returns_cors_preflight(self) -> None:
        response, body = self.request(
            "/v1/identity/NTH-000001",
            method="OPTIONS",
        )
        self.assertEqual(response.status, 204)
        self.assertEqual(response.getheader("Access-Control-Allow-Origin"), "*")
        self.assertEqual(response.getheader("Access-Control-Allow-Methods"), "GET, OPTIONS")
        self.assertEqual(body, b"")

    def test_write_options_rejects_unconfigured_browser_origin(self) -> None:
        response, body = self.request(
            "/v1/ingestion/bundles",
            method="OPTIONS",
            headers={"Origin": "https://attacker.example"},
        )
        self.assertEqual(response.status, 403)
        self.assertEqual(json.loads(body)["code"], "ORIGIN_NOT_ALLOWED")

    def test_write_options_allows_explicitly_configured_origin(self) -> None:
        import src.nothing_api as api_module

        old = api_module.WRITE_CORS_ALLOWED_ORIGINS
        api_module.WRITE_CORS_ALLOWED_ORIGINS = ("https://portal.example",)
        try:
            response, body = self.request(
                "/v1/ingestion/bundles",
                method="OPTIONS",
                headers={"Origin": "https://portal.example"},
            )
            self.assertEqual(response.status, 204)
            self.assertEqual(
                response.getheader("Access-Control-Allow-Origin"),
                "https://portal.example",
            )
            self.assertEqual(body, b"")
        finally:
            api_module.WRITE_CORS_ALLOWED_ORIGINS = old

    def test_unknown_route_returns_404_problem(self) -> None:
        response, body = self.request("/v1/unknown")
        self.assertEqual(response.status, 404)
        payload = json.loads(body)
        self.assertEqual(payload["code"], "NOT_FOUND")

    def test_health_and_readiness_endpoints(self) -> None:
        response, body = self.request("/healthz")
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Content-Type"), "application/json; charset=utf-8")
        self.assertEqual(json.loads(body)["status"], "ok")

        response, body = self.request("/readyz")
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(body)["status"], "ready")


    def test_multi_tenant_mode_fails_closed(self) -> None:
        import src.nothing_api as api_module

        old = api_module.TENANCY_MODE
        api_module.TENANCY_MODE = "multi-tenant"
        try:
            with self.assertRaises(AuthConfigurationError):
                build_server("127.0.0.1", 0)
        finally:
            api_module.TENANCY_MODE = old

    def test_http_log_sanitizes_query_strings(self) -> None:
        import io
        from contextlib import redirect_stdout

        from src.nothing_api import NothingApiHandler

        handler = object.__new__(NothingApiHandler)
        handler.command = "GET"
        handler.path = "/v1/billing/invoices?secret=do-not-log"
        handler.request_version = "HTTP/1.1"
        handler._nothing_request_id = "request-test"

        stream = io.StringIO()
        with redirect_stdout(stream):
            handler.log_message("%s", handler.path)

        line = stream.getvalue()
        self.assertIn("/v1/billing/invoices", line)
        self.assertNotIn("secret=do-not-log", line)

    def test_proxy_header_is_not_trusted_by_default(self) -> None:
        import src.nothing_api as api_module
        from email.message import Message
        from src.nothing_api import NothingApiHandler

        handler = object.__new__(NothingApiHandler)
        handler.headers = Message()
        handler.headers["X-Forwarded-For"] = "203.0.113.99"
        handler.client_address = ("198.51.100.7", 12345)

        old = api_module.TRUST_PROXY_HEADERS
        api_module.TRUST_PROXY_HEADERS = False
        try:
            self.assertEqual(handler._client_key(), "198.51.100.7")
            api_module.TRUST_PROXY_HEADERS = True
            self.assertEqual(handler._client_key(), "203.0.113.99")
        finally:
            api_module.TRUST_PROXY_HEADERS = old

    def test_gleif_search_endpoint_exposes_source_provenance_and_caution(self) -> None:
        from src.nothing_gleif import SOURCE_NAME, GleifSourceUnavailable

        fixture = {
            "source": SOURCE_NAME,
            "source_url": "https://api.gleif.org/api/v1/lei-records",
            "query": "Example Holdings",
            "observed_at": "2026-10-15T00:00:00Z",
            "result_count": 0,
            "results": [],
            "cache_hit": False,
            "interpretation": "A name match does not prove authority or general trustworthiness.",
        }
        with patch("src.nothing_api.search_gleif_entities", return_value=fixture) as lookup:
            response, body = self.request(
                "/v1/sources/gleif/search?name=Example%20Holdings"
            )
        self.assertEqual(response.status, 200)
        payload = json.loads(body)
        self.assertEqual(payload["data"]["source"], SOURCE_NAME)
        self.assertIn("does not prove", payload["data"]["interpretation"])
        lookup.assert_called_once_with("Example Holdings")

    def test_gleif_search_requires_one_name_parameter(self) -> None:
        with patch("src.nothing_api.search_gleif_entities") as lookup:
            response, body = self.request("/v1/sources/gleif/search?name=One&name=Two")
        self.assertEqual(response.status, 400)
        self.assertEqual(json.loads(body)["code"], "INVALID_QUERY")
        lookup.assert_not_called()

    def test_gleif_upstream_failure_returns_sanitized_503(self) -> None:
        from src.nothing_gleif import GleifSourceUnavailable

        with patch(
            "src.nothing_api.search_gleif_entities",
            side_effect=GleifSourceUnavailable("private upstream detail"),
        ):
            response, body = self.request("/v1/sources/gleif/search?name=Example%20Holdings")
        self.assertEqual(response.status, 503)
        self.assertEqual(json.loads(body)["code"], "SOURCE_UNAVAILABLE")
        self.assertNotIn("private upstream detail", body.decode("utf-8"))

if __name__ == "__main__":
    unittest.main()
