import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, hashHex, handleRequest } from "../workers/company-review/index.mjs";

const REQUEST_ID = "00000000-0000-4000-8000-000000000001";
const INVITATION_TOKEN = "verqivia-otp-flow-test-token";
const REVIEW_SECRET = "test-only-review-secret-which-is-at-least-32-characters";

class MemoryD1 {
  constructor(row) {
    this.row = structuredClone(row);
    this.events = [];
    this.failEventInsert = false;
  }

  async batch(statements) {
    const rowBefore = structuredClone(this.row);
    const eventsBefore = this.events.length;
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    } catch (error) {
      this.row = rowBefore;
      this.events.length = eventsBefore;
      throw error;
    }
  }

  prepare(sql) {
    const db = this;
    return {
      params: [],
      bind(...params) {
        this.params = params;
        return this;
      },
      async first() {
        const statement = sql.replace(/\s+/g, " ").trim();
        if (statement.startsWith("SELECT * FROM company_confirmation_requests")) {
          return structuredClone(db.row);
        }
        throw new Error("Unexpected D1 first() statement in OTP test.");
      },
      async run() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;

        if (statement.startsWith("UPDATE company_confirmation_requests SET otp_hash=")) {
          const [otpHash, otpExpiresAt, otpSentAt, reviewerEmailHash, updatedAt, requestId, sentBefore] = p;
          const cooldownPassed = !db.row.otp_sent_at || Date.parse(db.row.otp_sent_at) <= Date.parse(sentBefore);
          if (db.row.request_id !== requestId || db.row.status !== "SENT" ||
              Number(db.row.otp_send_count || 0) >= 3 || !cooldownPassed) {
            return { meta: { changes: 0 } };
          }
          Object.assign(db.row, {
            otp_hash: otpHash,
            otp_expires_at: otpExpiresAt,
            otp_sent_at: otpSentAt,
            otp_send_count: Number(db.row.otp_send_count || 0) + 1,
            otp_attempts: 0,
            reviewer_email_hash: reviewerEmailHash,
            updated_at: updatedAt,
          });
          return { meta: { changes: 1 } };
        }

        if (statement.startsWith("UPDATE company_confirmation_requests SET otp_attempts=otp_attempts+1")) {
          const [updatedAt, requestId, expectedHash] = p;
          if (db.row.request_id !== requestId || db.row.status !== "SENT" ||
              db.row.otp_hash !== expectedHash || Number(db.row.otp_attempts || 0) >= 5) {
            return { meta: { changes: 0 } };
          }
          db.row.otp_attempts = Number(db.row.otp_attempts || 0) + 1;
          db.row.updated_at = updatedAt;
          return { meta: { changes: 1 } };
        }

        if (statement.startsWith("UPDATE company_confirmation_requests SET status='RESPONSE_RECEIVED_UNVERIFIED'")) {
          const [responseJson, responseAt, updatedAt, requestId, expectedHash, expiresAfter] = p;
          const valid = db.row.request_id === requestId &&
            db.row.status === "SENT" &&
            db.row.otp_hash === expectedHash &&
            db.row.otp_expires_at &&
            Date.parse(db.row.otp_expires_at) > Date.parse(expiresAfter) &&
            Number(db.row.otp_attempts || 0) < 5;
          if (!valid) return { meta: { changes: 0 } };
          Object.assign(db.row, {
            status: "RESPONSE_RECEIVED_UNVERIFIED",
            response_json: responseJson,
            response_at: responseAt,
            otp_hash: null,
            otp_expires_at: null,
            updated_at: updatedAt,
          });
          return { meta: { changes: 1 } };
        }

        if (statement.startsWith("INSERT INTO company_confirmation_events")) {
          if (db.failEventInsert) throw new Error("synthetic event-table failure");
          db.events.push({ sql: statement, params: p });
          return { meta: { changes: 1 } };
        }

        throw new Error("Unexpected D1 run() statement in OTP test: " + statement);
      },
    };
  }
}

async function makeSeededRequest() {
  const claims = [{
    claim_id: "CLM-OTP-1",
    statement: "This is a synthetic claim used only for the OTP test.",
    source_urls: ["https://example.com/evidence"],
  }];
  return {
    request_id: REQUEST_ID,
    organization_name: "VERQIVIA Synthetic QA",
    organization_domain: "example.com",
    recipient_email: "reviewer@example.com",
    record_id: "VERQIVIA-OTP-SYNTHETIC",
    record_url: "https://verqivia.ir/verify.html",
    claims_json: canonicalJson(claims),
    claims_sha256: await hashHex(canonicalJson(claims)),
    token_sha256: await hashHex(INVITATION_TOKEN),
    status: "SENT",
    created_at: new Date().toISOString(),
    sent_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    otp_hash: null,
    otp_expires_at: null,
    otp_sent_at: null,
    otp_send_count: 0,
    otp_attempts: 0,
    reviewer_email_hash: null,
    response_json: null,
  };
}

function postJson(path, payload) {
  return new Request("https://worker.example" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

test("OTP state change rolls back when its audit event cannot be inserted", async () => {
  const seed = await makeSeededRequest();
  const DB = new MemoryD1(seed);
  DB.failEventInsert = true;
  const env = {
    DB,
    RESEND_API_KEY: "re_test_only_not_a_real_key",
    NOTHING_EMAIL_FROM: "VERQIVIA <notifications@mail.verqivia.ir>",
    NOTHING_COMPANY_REVIEW_SECRET: REVIEW_SECRET,
  };
  let providerCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    providerCalls += 1;
    return new Response(JSON.stringify({ id: "should-not-be-sent" }), { status: 200 });
  };
  try {
    const response = await handleRequest(postJson("/v1/company-review/send-code", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      reviewer_email: "reviewer@example.com",
    }), env);
    assert.equal(response.status, 503);
    assert.equal(DB.row.otp_hash, null);
    assert.equal(DB.row.otp_expires_at, null);
    assert.equal(DB.row.otp_send_count, 0);
    assert.equal(DB.events.length, 0);
    assert.equal(providerCalls, 0, "the email must not be sent before the OTP state and event are committed");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("company review OTP: rejects another email domain, sends a hashed 10-minute code, validates once, and records an unverified response", async () => {
  const seed = await makeSeededRequest();
  const DB = new MemoryD1(seed);
  const env = {
    DB,
    RESEND_API_KEY: "re_test_only_not_a_real_key",
    NOTHING_EMAIL_FROM: "VERQIVIA <notifications@mail.verqivia.ir>",
    NOTHING_COMPANY_REVIEW_SECRET: REVIEW_SECRET,
  };

  const originalFetch = globalThis.fetch;
  let providerCalls = 0;
  let sentMessage = null;
  globalThis.fetch = async (url, init = {}) => {
    providerCalls += 1;
    assert.equal(String(url), "https://api.resend.com/emails");
    assert.equal(init.method, "POST");
    assert.ok(init.headers.authorization.startsWith("Bearer "));
    sentMessage = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: "resend-otp-unit-test-message" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const wrongDomain = await handleRequest(postJson("/v1/company-review/send-code", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      reviewer_email: "reviewer@other.example",
    }), env);
    assert.equal(wrongDomain.status, 400);
    assert.equal((await wrongDomain.json()).code, "EMAIL_DOMAIN_MISMATCH");
    assert.equal(providerCalls, 0);

    const sentAtStart = Date.now();
    const sendResponse = await handleRequest(postJson("/v1/company-review/send-code", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      reviewer_email: "reviewer@example.com",
    }), env);
    assert.equal(sendResponse.status, 200);
    const sendBody = await sendResponse.json();
    assert.equal(sendBody.data.status, "code_sent");
    assert.equal(providerCalls, 1);
    assert.equal(sentMessage.to[0], "reviewer@example.com");
    assert.match(sentMessage.subject, /access code/i);

    const match = /one-time VERQIVIA review code is (\d{8})/.exec(sentMessage.text);
    assert.ok(match, "provider payload should contain an eight-digit one-time code");
    const code = match[1];
    const expectedHash = await hashHex(REQUEST_ID + ":" + code + ":" + REVIEW_SECRET);
    assert.equal(DB.row.otp_hash, expectedHash);
    assert.notEqual(DB.row.otp_hash, code);
    const expiryMs = Date.parse(DB.row.otp_expires_at) - sentAtStart;
    assert.ok(expiryMs > 9 * 60 * 1000 && expiryMs <= 10 * 60 * 1000 + 1000);
    assert.equal(DB.row.otp_send_count, 1);

    const invalidCode = code === "99999999" ? "99999998" : "99999999";
    const invalidResponse = await handleRequest(postJson("/v1/company-review/respond", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      code: invalidCode,
      reviewer_name: "Synthetic Reviewer",
      reviewer_role: "QA",
      authority_declared: false,
      responses: [{ claim_id: "CLM-OTP-1", decision: "unable" }],
    }), env);
    assert.equal(invalidResponse.status, 400);
    assert.equal((await invalidResponse.json()).code, "INVALID_CODE");
    assert.equal(DB.row.otp_attempts, 1);

    const validResponse = await handleRequest(postJson("/v1/company-review/respond", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      code,
      reviewer_name: "Synthetic Reviewer",
      reviewer_role: "QA",
      authority_declared: false,
      responses: [{ claim_id: "CLM-OTP-1", decision: "unable" }],
    }), env);
    assert.equal(validResponse.status, 200);
    const validBody = await validResponse.json();
    assert.equal(validBody.data.status, "RESPONSE_RECEIVED_UNVERIFIED");
    assert.equal(DB.row.status, "RESPONSE_RECEIVED_UNVERIFIED");
    assert.equal(DB.row.otp_hash, null, "one-time code hash must be cleared after successful use");
    assert.equal(DB.row.otp_expires_at, null, "one-time code expiry must be cleared after successful use");
    assert.equal(JSON.parse(DB.row.response_json).responses[0].decision, "unable");
    assert.ok(DB.events.some((event) => event.params[1] === "REVIEW_CODE_QUEUED"));
    assert.ok(DB.events.some((event) => event.params[1] === "RESPONSE_RECEIVED_UNVERIFIED"));

    const replay = await handleRequest(postJson("/v1/company-review/respond", {
      request_id: REQUEST_ID,
      token: INVITATION_TOKEN,
      code,
      reviewer_name: "Synthetic Reviewer",
      reviewer_role: "QA",
      authority_declared: false,
      responses: [{ claim_id: "CLM-OTP-1", decision: "unable" }],
    }), env);
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).code, "RESPONSE_ALREADY_SUBMITTED");
    assert.equal(providerCalls, 1, "only the single mock provider send should occur");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
