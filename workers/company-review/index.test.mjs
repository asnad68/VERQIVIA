import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ApiError, canonicalJson, normalizeDomain, normalizeEmail, organizationInvitationUrl, safeEqual, validateClaims, validateClaimDispute, nextClaimDisputeStatus, hashHex, handleRequest } from "./index.mjs";
import companyReviewWorker from "./index.mjs";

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

test("rejects oversized declared JSON bodies before parsing", async () => {
  const request = new Request("https://worker.example/v1/admin/email/test", {
    method: "POST",
    headers: { "content-length": "65537" },
  });
  const response = await handleRequest(request, {});
  assert.equal(response.status, 413);
  const body = await response.json();
  assert.equal(body.code, "BODY_TOO_LARGE");
});

test("rejects oversized chunked JSON bodies and cancels the stream", async () => {
  let cancelled = false;
  let pulls = 0;
  const bodyStream = new ReadableStream({
    pull(controller) {
      pulls += 1;
      if (pulls <= 3) controller.enqueue(new Uint8Array(40 * 1024));
      else controller.close();
    },
    cancel() { cancelled = true; },
  });
  const request = new Request("https://worker.example/v1/admin/email/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: bodyStream,
    duplex: "half",
  });
  const response = await handleRequest(request, {});
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code, "BODY_TOO_LARGE");
  assert.equal(cancelled, true);
});

test("rejects malformed Content-Length and invalid UTF-8 request bodies", async () => {
  const malformedLength = await handleRequest(new Request("https://worker.example/v1/admin/email/test", {
    method: "POST",
    headers: { "content-length": "not-a-number" },
  }), {});
  assert.equal(malformedLength.status, 400);
  assert.equal((await malformedLength.json()).code, "INVALID_CONTENT_LENGTH");

  const invalidUtf8 = await handleRequest(new Request("https://worker.example/v1/admin/email/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: new Uint8Array([0xc3, 0x28]),
  }), {});
  assert.equal(invalidUtf8.status, 400);
  assert.equal((await invalidUtf8.json()).code, "INVALID_JSON");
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


const DISPUTE_ORG_TOKEN = "test-organization-session-token-with-sufficient-length-123456";
const DISPUTE_ADMIN_TOKEN = "test-admin-review-token-with-sufficient-length-123456";

class ClaimDisputeD1 {
  constructor() {
    const now = new Date().toISOString();
    this.identities = new Map([["NTH-123456", {
      nothing_id: "NTH-123456",
      identity_json: canonicalJson({
        nothing_id: "NTH-123456",
        version: "0.1",
        subject: { name: "Example Public Company", type: "business" },
        claims: [{
          claim_id: "CLM-123456",
          statement: "Example Public Company operates a research facility in Example City.",
          status: "SOURCE-VERIFIED"
        }]
      }),
      record_metadata_json: "{}",
      profile_metadata_json: "{}",
      revision: 5,
      created_at: now,
      updated_at: now
    }]]);
    this.sessions = new Map();
    this.disputes = new Map();
    this.events = new Map();
    this.rateLimits = new Map();
    this.verificationEvents = new Map();
  }

  async addSession(token, organizationId = "ORG-REPORTER", role = "OWNER") {
    const hash = await hashHex(token);
    this.sessions.set(hash, {
      session_hash: hash,
      user_id: "USR-" + organizationId,
      organization_id: organizationId,
      expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      revoked_at: null,
      email: "reviewer@example.test",
      display_name: "Organization Reviewer",
      role,
      user_status: "ACTIVE",
      organization_name: organizationId,
      domain: "example.test",
      organization_state: "ACTIVE",
      nothing_id: "NTH-123456"
    });
  }

  prepare(sql) {
    const db = this;
    return {
      sql,
      params: [],
      bind(...params) { this.params = params; return this; },
      async first() {
        const statement = this.sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("SELECT s.session_hash,s.user_id,s.organization_id")) {
          return structuredClone(db.sessions.get(p[0]) || null);
        }
        if (statement.startsWith("SELECT request_count FROM verqivia_org_rate_limits")) {
          return { request_count: db.rateLimits.get(p[0])?.request_count || 0 };
        }
        if (statement.startsWith("SELECT nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at FROM verqivia_identities")) {
          return structuredClone(db.identities.get(p[0]) || null);
        }
        if (statement.startsWith("SELECT status FROM verqivia_claim_disputes WHERE dispute_id=")) {
          const row = db.disputes.get(p[0]);
          return row ? { status: row.status } : null;
        }
        if (statement.startsWith("SELECT * FROM verqivia_claim_disputes WHERE dispute_id=? AND organization_id=?")) {
          const row = db.disputes.get(p[0]);
          return row && row.organization_id === p[1] ? structuredClone(row) : null;
        }
        throw new Error("Unexpected claim-dispute D1 first() statement: " + statement);
      },
      async all() {
        const statement = this.sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("SELECT event_id,record_json,occurred_at FROM verqivia_verification_events")) {
          return { results: structuredClone([...db.verificationEvents.values()].filter(row => row.nothing_id === p[0])) };
        }
        if (statement.startsWith("SELECT * FROM verqivia_claim_disputes WHERE organization_id=")) {
          return { results: structuredClone([...db.disputes.values()].filter(row => row.organization_id === p[0])) };
        }
        if (statement.startsWith("SELECT event_id,actor_type,actor_user_id,event_type,payload_json,occurred_at FROM verqivia_claim_dispute_events")) {
          return { results: structuredClone([...db.events.values()].filter(row => row.dispute_id === p[0] && row.organization_id === p[1])) };
        }
        throw new Error("Unexpected claim-dispute D1 all() statement: " + statement);
      },
      async run() {
        const statement = this.sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("INSERT INTO verqivia_org_rate_limits")) {
          const prior = db.rateLimits.get(p[0]);
          const reset = prior && prior.window_started_at <= p[2];
          db.rateLimits.set(p[0], {
            window_started_at: reset ? p[1] : prior?.window_started_at || p[1],
            request_count: reset ? 1 : (prior?.request_count || 0) + 1
          });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("INSERT INTO verqivia_claim_disputes")) {
          const row = {
            dispute_id: p[0], organization_id: p[1], submitted_by_user_id: p[2],
            nothing_id: p[3], claim_id: p[4], claim_statement_snapshot: p[5],
            claim_status_snapshot: p[6], identity_revision_snapshot: p[7],
            category: p[8], description: p[9], proposed_correction: p[10],
            evidence_urls_json: p[11], status: "OPEN", submitted_at: p[12],
            updated_at: p[13], resolved_at: null
          };
          if (db.disputes.has(row.dispute_id)) return { meta: { changes: 0 } };
          db.disputes.set(row.dispute_id, row);
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("INSERT INTO verqivia_claim_dispute_events")) {
          const row = {
            event_id: p[0], dispute_id: p[1], organization_id: p[2],
            actor_type: statement.includes("'VERQIVIA_ADMIN'") ? "VERQIVIA_ADMIN" : "ORG_USER",
            actor_user_id: statement.includes("'VERQIVIA_ADMIN'") ? null : p[3],
            event_type: statement.includes("'SUBMITTED'") ? "SUBMITTED" : p[2],
            payload_json: statement.includes("'SUBMITTED'") ? p[4] : p[3],
            occurred_at: statement.includes("'SUBMITTED'") ? p[5] : p[4]
          };
          if (statement.includes("SELECT ?,?,organization_id")) {
            const dispute = db.disputes.get(p[1]);
            if (!dispute || dispute.status !== p[6] || dispute.updated_at !== p[7]) return { meta: { changes: 0 } };
            row.organization_id = dispute.organization_id;
            row.event_type = p[2];
            row.payload_json = p[3];
            row.occurred_at = p[4];
          }
          if (db.events.has(row.event_id)) return { meta: { changes: 0 } };
          db.events.set(row.event_id, row);
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE verqivia_claim_disputes SET status=")) {
          const row = db.disputes.get(p[3]);
          if (!row || row.status !== p[4]) return { meta: { changes: 0 } };
          Object.assign(row, { status: p[0], updated_at: p[1], resolved_at: p[2] });
          return { meta: { changes: 1 } };
        }
        throw new Error("Unexpected claim-dispute D1 run() statement: " + statement);
      }
    };
  }

  async batch(statements) {
    const beforeDisputes = structuredClone(this.disputes);
    const beforeEvents = structuredClone(this.events);
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    } catch (error) {
      this.disputes = beforeDisputes;
      this.events = beforeEvents;
      throw error;
    }
  }
}

function disputeRequest(path, method, payload, token, admin = false) {
  return new Request("https://worker.example" + path, {
    method,
    headers: {
      Origin: "https://verqivia.ir",
      "content-type": "application/json",
      Authorization: "Bearer " + token,
      "CF-Connecting-IP": "203.0.113.44"
    },
    body: method === "GET" ? undefined : JSON.stringify(payload)
  });
}

test("claim dispute API snapshots claims, scopes cases by organization and preserves identity during admin review", async () => {
  const DB = new ClaimDisputeD1();
  await DB.addSession(DISPUTE_ORG_TOKEN, "ORG-REPORTER", "OWNER");
  await DB.addSession("second-org-session-token-with-sufficient-length-123456", "ORG-OTHER", "OWNER");
  const env = {
    DB,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true",
    NOTHING_COMPANY_REVIEW_SECRET: "test-organization-rate-limit-secret-over-thirty-two-characters",
    NOTHING_COMPANY_REVIEW_ADMIN_TOKEN: DISPUTE_ADMIN_TOKEN,
    NOTHING_ALLOWED_ORIGIN: "https://verqivia.ir"
  };
  const originalIdentity = DB.identities.get("NTH-123456").identity_json;
  const submitted = await handleRequest(disputeRequest("/v1/organization/claim-disputes", "POST", {
    nothing_id: "NTH-123456",
    claim_id: "CLM-123456",
    category: "FACTUAL_ERROR",
    description: "The public statement names the wrong location and needs an independent source check.",
    proposed_correction: "The facility is located in Example District.",
    evidence_urls: ["https://official.example.test/registry/record"]
  }, DISPUTE_ORG_TOKEN), env);
  assert.equal(submitted.status, 200);
  const created = (await submitted.json()).data;
  assert.equal(created.status, "OPEN");
  assert.match(created.dispute_id, /^[0-9a-f-]{36}$/);
  assert.equal(DB.disputes.get(created.dispute_id).claim_statement_snapshot,
    "Example Public Company operates a research facility in Example City.");
  assert.equal(DB.disputes.get(created.dispute_id).claim_status_snapshot, "SOURCE-VERIFIED");
  assert.equal(DB.disputes.get(created.dispute_id).identity_revision_snapshot, 5);
  assert.equal(DB.events.size, 1);
  assert.equal([...DB.events.values()][0].event_type, "SUBMITTED");

  const listed = await handleRequest(disputeRequest("/v1/organization/claim-disputes", "GET", {}, DISPUTE_ORG_TOKEN), env);
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).data.count, 1);

  const otherOrgRead = await handleRequest(disputeRequest(
    "/v1/organization/claim-disputes/" + created.dispute_id, "GET", {},
    "second-org-session-token-with-sufficient-length-123456"
  ), env);
  assert.equal(otherOrgRead.status, 404);
  assert.equal((await otherOrgRead.json()).code, "CLAIM_DISPUTE_NOT_FOUND");

  const adminDecision = await handleRequest(disputeRequest("/v1/admin/claim-disputes/transition", "POST", {
    dispute_id: created.dispute_id,
    decision: "require_correction",
    review_note: "The linked primary source supports the report; publish a separately reviewed correction."
  }, DISPUTE_ADMIN_TOKEN, true), env);
  assert.equal(adminDecision.status, 200);
  const decision = (await adminDecision.json()).data;
  assert.equal(decision.status, "CORRECTION_REQUIRED");
  assert.equal(decision.claim_changed, false);
  assert.equal(DB.disputes.get(created.dispute_id).status, "CORRECTION_REQUIRED");
  assert.equal(DB.events.size, 2);
  assert.equal(DB.identities.get("NTH-123456").identity_json, originalIdentity);
  const reviewEvent = [...DB.events.values()].find(item => item.event_type === "CORRECTION_REQUIRED");
  assert.ok(reviewEvent);
  assert.equal(JSON.parse(reviewEvent.payload_json).claim_mutated, false);
});

test("claim dispute API rejects unauthenticated submission and failed admin decisions", async () => {
  const DB = new ClaimDisputeD1();
  await DB.addSession(DISPUTE_ORG_TOKEN);
  const env = {
    DB,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true",
    NOTHING_COMPANY_REVIEW_SECRET: "test-organization-rate-limit-secret-over-thirty-two-characters",
    NOTHING_COMPANY_REVIEW_ADMIN_TOKEN: DISPUTE_ADMIN_TOKEN,
    NOTHING_ALLOWED_ORIGIN: "https://verqivia.ir"
  };
  const unauthorized = await handleRequest(new Request("https://worker.example/v1/organization/claim-disputes", {
    method: "POST",
    headers: { Origin: "https://verqivia.ir", "content-type": "application/json" },
    body: JSON.stringify({
      nothing_id: "NTH-123456",
      claim_id: "CLM-123456",
      category: "OTHER",
      description: "This dispute must not be accepted without an authenticated organization account."
    })
  }), env);
  assert.equal(unauthorized.status, 401);
  assert.equal((await unauthorized.json()).code, "ORGANIZATION_AUTH_REQUIRED");

  const noAdmin = await handleRequest(new Request("https://worker.example/v1/admin/claim-disputes", {
    headers: { Origin: "https://verqivia.ir" }
  }), env);
  assert.equal(noAdmin.status, 403);
  assert.equal((await noAdmin.json()).code, "ADMIN_AUTH_FAILED");
  assert.equal(DB.disputes.size, 0);
});


test("daily Worker cron invokes cleanup for all expired organization security artifacts", async () => {
  const calls = [];
  const scheduledTime = Date.parse("2026-12-29T03:17:00.000Z");
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            return {
              async run() {
                calls.push({ sql, values });
                return { meta: { changes: calls.length } };
              }
            };
          }
        };
      }
    }
  };

  assert.equal(typeof companyReviewWorker.scheduled, "function");
  await companyReviewWorker.scheduled(
    { cron: "17 3 * * *", scheduledTime },
    env,
    {},
  );

  assert.equal(calls.length, 6);
  assert.match(calls[0].sql, /DELETE FROM verqivia_org_auth_challenges/);
  assert.match(calls[1].sql, /DELETE FROM verqivia_org_sessions/);
  assert.match(calls[2].sql, /DELETE FROM verqivia_org_rate_limits/);
  assert.match(calls[3].sql, /UPDATE verqivia_org_invitations SET status='EXPIRED'/);
  assert.match(calls[4].sql, /DELETE FROM verqivia_org_invitations/);
  assert.match(calls[5].sql, /DELETE FROM verqivia_organizations/);
  assert.equal(
    calls[0].values[0],
    new Date(scheduledTime - 7 * 24 * 60 * 60 * 1000).toISOString(),
  );
  assert.equal(
    calls[1].values[0],
    new Date(scheduledTime - 30 * 24 * 60 * 60 * 1000).toISOString(),
  );
});

test("Wrangler config enables the daily cleanup cron in UTC", async () => {
  const wrangler = await readFile(new URL("../../wrangler.toml", import.meta.url), "utf8");
  assert.match(wrangler, /\[triggers\]\s*crons\s*=\s*\[\s*"17 3 \* \* \*"\s*\]/s);
});
