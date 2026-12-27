import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, canonicalJson, normalizeDomain, normalizeEmail, organizationInvitationUrl, safeEqual, validateClaims, validateClaimDispute, nextClaimDisputeStatus, handleRequest } from "./index.mjs";

test("organization invitation URLs preserve the configured public base path and require HTTPS", () => {
  const projectUrl = new URL(organizationInvitationUrl("https://asnad68.github.io/VERQIVIA", "invite-123", "token-456"));
  assert.equal(projectUrl.origin, "https://asnad68.github.io");
  assert.equal(projectUrl.pathname, "/VERQIVIA/organization.html");
  assert.equal(projectUrl.hash, "#invite=invite-123&token=token-456");

  const customDomainUrl = new URL(organizationInvitationUrl("https://verqivia.ir", "invite-123", "token-456"));
  assert.equal(customDomainUrl.pathname, "/organization.html");

  assert.throws(() => organizationInvitationUrl("http://verqivia.ir", "invite-123", "token-456"), (error) =>
    error instanceof ApiError && error.code === "PUBLIC_SITE_NOT_CONFIGURED"
  );
});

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

test("keeps canonical website origins allowed even when an older single-origin variable exists", async () => {
  for (const origin of [
    "https://verqivia.ir",
    "https://www.verqivia.ir",
    "https://asnad68.github.io",
  ]) {
    const accepted = await handleRequest(new Request("https://worker.example/v1/company-review/status?record_id=NTH-1", {
      headers: { Origin: origin },
    }), { NOTHING_ALLOWED_ORIGIN: "https://asnad68.github.io" });
    // The test environment has no D1 binding, so 503 proves CORS passed and the
    // request reached the route's database check rather than being rejected by CORS.
    assert.equal(accepted.status, 503);
    assert.equal(accepted.headers.get("access-control-allow-origin"), origin);
  }
});

test("supports browser preflight requests from the canonical domain", async () => {
  const response = await handleRequest(new Request("https://worker.example/v1/company-review/details", {
    method: "OPTIONS",
    headers: {
      Origin: "https://verqivia.ir",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "Content-Type",
    },
  }), {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://verqivia.ir");
  assert.match(response.headers.get("access-control-allow-headers") || "", /Content-Type/i);
});

test("rejects browser origins outside the configured allow-list", async () => {
  const response = await handleRequest(new Request("https://worker.example/v1/company-review/status?record_id=NTH-1", {
    headers: { Origin: "https://evil.example" },
  }), {});
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});


test("claim dispute validator accepts a scoped report with HTTPS evidence only", () => {
  const validated = validateClaimDispute({
    nothing_id: "NTH-123456",
    claim_id: "CLM-654321",
    category: "factual_error",
    description: "The organization name in this statement is materially incorrect.",
    proposed_correction: "Use the registered legal name shown in the official registry.",
    evidence_urls: ["https://registry.example/company/123"]
  });
  assert.equal(validated.category, "FACTUAL_ERROR");
  assert.equal(validated.nothing_id, "NTH-123456");
  assert.deepEqual(validated.evidence_urls, ["https://registry.example/company/123"]);
});

test("claim dispute validator rejects unsupported identifiers, categories and unsafe evidence URLs", () => {
  const base = {
    nothing_id: "NTH-123456",
    claim_id: "CLM-654321",
    category: "OTHER",
    description: "The source appears to attribute this statement to the wrong entity.",
    evidence_urls: []
  };
  assert.throws(() => validateClaimDispute({ ...base, nothing_id: "NTH-1" }), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE"
  );
  assert.throws(() => validateClaimDispute({ ...base, category: "APPROVE" }), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE_CATEGORY"
  );
  assert.throws(() => validateClaimDispute({ ...base, evidence_urls: ["http://example.com"] }), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE_EVIDENCE"
  );
  assert.throws(() => validateClaimDispute({ ...base, evidence_urls: ["https://user:pass@example.com/private"] }), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE_EVIDENCE"
  );
  assert.throws(() => validateClaimDispute({ ...base, description: "too short" }), (error) =>
    error instanceof ApiError && error.code === "INVALID_REQUEST"
  );
});

test("claim dispute lifecycle allows only explicit, one-way review transitions", () => {
  assert.deepEqual(nextClaimDisputeStatus("OPEN", "start_review"), {
    status: "UNDER_REVIEW", event_type: "REVIEW_STARTED"
  });
  assert.deepEqual(nextClaimDisputeStatus("NEEDS_INFORMATION", "start_review"), {
    status: "UNDER_REVIEW", event_type: "REVIEW_STARTED"
  });
  assert.deepEqual(nextClaimDisputeStatus("UNDER_REVIEW", "require_correction"), {
    status: "CORRECTION_REQUIRED", event_type: "CORRECTION_REQUIRED"
  });
  assert.throws(() => nextClaimDisputeStatus("CORRECTION_REQUIRED", "start_review"), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE_TRANSITION"
  );
  assert.throws(() => nextClaimDisputeStatus("NOT_SUBSTANTIATED", "request_information"), (error) =>
    error instanceof ApiError && error.code === "INVALID_DISPUTE_TRANSITION"
  );
});

test("claim dispute intake stays disabled when organization self-service is disabled", async () => {
  const response = await handleRequest(new Request("https://worker.example/v1/organization/claim-disputes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      nothing_id: "NTH-123456",
      claim_id: "CLM-654321",
      category: "OTHER",
      description: "This public claim appears to describe a different organization."
    })
  }), {});
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.code, "ORGANIZATION_SELF_SERVICE_DISABLED");
});
