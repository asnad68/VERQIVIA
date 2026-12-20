import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, canonicalJson, normalizeDomain, normalizeEmail, safeEqual, validateClaims, handleRequest } from "./index.mjs";

test("normalizes company domains and exact-domain email", () => {
  assert.equal(normalizeDomain("Example.COM."), "example.com");
  assert.equal(normalizeEmail("Reviewer@Example.com", "example.com"), "reviewer@example.com");
  assert.throws(() => normalizeEmail("reviewer@other.example", "example.com"), (error) =>
    error instanceof ApiError && error.code === "EMAIL_DOMAIN_MISMATCH"
  );
  assert.throws(() => normalizeDomain("https://example.com/path"), (error) =>
    error instanceof ApiError && error.code === "INVALID_DOMAIN"
  );
});

test("canonical claim JSON is stable across object-key order", () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
  const first = [{ claim_id: "CLM-1", statement: "A", source_urls: [] }];
  const second = [{ source_urls: [], statement: "A", claim_id: "CLM-1" }];
  assert.equal(canonicalJson(first), canonicalJson(second));
});

test("claim validator rejects duplicates, non-HTTPS sources and empty claims", () => {
  assert.throws(() => validateClaims([
    { claim_id: "A", statement: "Claim A" },
    { claim_id: "A", statement: "Claim duplicate" },
  ]), /Claim IDs must be unique/);
  assert.throws(() => validateClaims([
    { claim_id: "A", statement: "Claim A", source_urls: ["http://example.com"] },
  ]), /Evidence links must use HTTPS/);
  assert.throws(() => validateClaims([]), /between 1 and 20/);
});

test("constant-time comparison helper rejects mismatches", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "ab"), false);
});

test("live endpoints fail closed if database is not configured", async () => {
  const response = await handleRequest(new Request("https://worker.example/v1/company-review/status?record_id=NTH-1"), {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "DATABASE_NOT_CONFIGURED");
  assert.equal(body.error.code, "DATABASE_NOT_CONFIGURED");
  assert.match(body.error.detail, /database is not configured/i);
});

test("allows only the configured browser origin", async () => {
  const accepted = await handleRequest(new Request("https://worker.example/v1/company-review/status?record_id=NTH-1", {
    headers: { Origin: "https://asnad68.github.io" },
  }), {});
  assert.equal(accepted.status, 503);
  assert.equal(accepted.headers.get("access-control-allow-origin"), "https://asnad68.github.io");
  const rejected = await handleRequest(new Request("https://worker.example/v1/company-review/status?record_id=NTH-1", {
    headers: { Origin: "https://evil.example" },
  }), {});
  assert.equal(rejected.status, 403);
});
