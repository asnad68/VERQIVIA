import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../workers/company-review/index.mjs";

const ADMIN_TOKEN = "test-admin-token-that-is-long-enough-for-the-test-only";
const REVIEW_SECRET = "test-review-secret-that-is-long-enough-for-this-test";
const RECIPIENT = "nfts6868@gmail.com";

class AdminQaD1 {
  constructor() {
    this.row = null;
    this.events = [];
  }

  async batch(statements) {
    const results = [];
    for (const statement of statements) results.push(await statement.run());
    return results;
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
        const p = this.params;
        if (statement.startsWith("SELECT request_id FROM company_confirmation_requests")) {
          if (db.row && db.row.recipient_email === p[0] &&
              db.row.record_id.startsWith("VERQIVIA-OTP-QA-") &&
              ["SENT", "RESPONSE_RECEIVED_UNVERIFIED"].includes(db.row.status) &&
              Date.parse(db.row.expires_at) > Date.parse(p[1])) {
            return { request_id: db.row.request_id };
          }
          return null;
        }
        if (statement.startsWith("SELECT * FROM company_confirmation_requests")) {
          return db.row && db.row.request_id === p[0] ? structuredClone(db.row) : null;
        }
        throw new Error("Unexpected D1 first() statement: " + statement);
      },
      async run() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("INSERT INTO company_confirmation_requests")) {
          db.row = {
            request_id: p[0], organization_name: p[1], organization_domain: p[2],
            recipient_email: p[3], record_id: p[4], record_url: p[5], claims_json: p[6],
            claims_sha256: p[7], token_sha256: p[8], status: "SENT", created_at: p[9],
            sent_at: p[10], expires_at: p[11], otp_send_count: 0, otp_attempts: 0,
            updated_at: p[12], otp_hash: null, otp_expires_at: null, otp_sent_at: null,
            reviewer_email_hash: null, response_json: null
          };
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE company_confirmation_requests SET otp_hash=")) {
          const [otpHash, otpExpiresAt, otpSentAt, reviewerEmailHash, updatedAt, requestId, sentBefore] = p;
          if (!db.row || db.row.request_id !== requestId || db.row.status !== "SENT" ||
              Number(db.row.otp_send_count || 0) >= 3 ||
              (db.row.otp_sent_at && Date.parse(db.row.otp_sent_at) > Date.parse(sentBefore))) {
            return { meta: { changes: 0 } };
          }
          Object.assign(db.row, {
            otp_hash: otpHash, otp_expires_at: otpExpiresAt, otp_sent_at: otpSentAt,
            otp_send_count: Number(db.row.otp_send_count || 0) + 1, otp_attempts: 0,
            reviewer_email_hash: reviewerEmailHash, updated_at: updatedAt
          });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE company_confirmation_requests SET status='RESPONSE_RECEIVED_UNVERIFIED'")) {
          const [responseJson, responseAt, updatedAt, requestId, expectedHash, expiresAfter] = p;
          if (!db.row || db.row.request_id !== requestId || db.row.status !== "SENT" ||
              db.row.otp_hash !== expectedHash || !db.row.otp_expires_at ||
              Date.parse(db.row.otp_expires_at) <= Date.parse(expiresAfter) ||
              Number(db.row.otp_attempts || 0) >= 5) {
            return { meta: { changes: 0 } };
          }
          Object.assign(db.row, {
            status: "RESPONSE_RECEIVED_UNVERIFIED", response_json: responseJson,
            response_at: responseAt, otp_hash: null, otp_expires_at: null, updated_at: updatedAt
          });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("INSERT INTO company_confirmation_events")) {
          db.events.push({ sql: statement, params: p });
          return { meta: { changes: 1 } };
        }
        throw new Error("Unexpected D1 run() statement: " + statement);
      }
    };
  }
}

function postJson(path, payload, auth = true) {
  const headers = { "content-type": "application/json" };
  if (auth) headers.Authorization = "Bearer " + ADMIN_TOKEN;
  return new Request("https://worker.example" + path, {
    method: "POST", headers, body: JSON.stringify(payload || {})
  });
}

test("admin-only OTP QA creates a private synthetic link, pins code delivery to the configured mailbox, and never confirms a company", async () => {
  const DB = new AdminQaD1();
  const env = {
    DB,
    RESEND_API_KEY: "re_test_only_not_a_real_key",
    NOTHING_EMAIL_FROM: "VERQIVIA <notifications@mail.verqivia.ir>",
    NOTHING_EMAIL_TEST_RECIPIENT: RECIPIENT,
    NOTHING_PUBLIC_SITE_ORIGIN: "https://verqivia.ir",
    NOTHING_COMPANY_REVIEW_ENABLED: "false",
    NOTHING_COMPANY_REVIEW_ADMIN_TOKEN: ADMIN_TOKEN,
    NOTHING_COMPANY_REVIEW_SECRET: REVIEW_SECRET
  };

  const originalFetch = globalThis.fetch;
  const messages = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.equal(String(url), "https://api.resend.com/emails");
    assert.equal(init.method, "POST");
    messages.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ id: "resend-qa-" + messages.length }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };

  try {
    const unauthorized = await handleRequest(postJson("/v1/admin/company-review/otp-test", {}, false), env);
    assert.equal(unauthorized.status, 403);
    assert.equal(messages.length, 0);

    const started = await handleRequest(postJson("/v1/admin/company-review/otp-test", {}), env);
    assert.equal(started.status, 200);
    const startedBody = await started.json();
    assert.equal(startedBody.data.status, "test_invitation_sent");
    assert.equal(startedBody.data.recipient_hint, "n***@gmail.com");
    assert.equal(env.NOTHING_COMPANY_REVIEW_ENABLED, "false");
    assert.equal(DB.row.organization_name, "VERQIVIA Synthetic QA (not a real company)");
    assert.equal(DB.row.recipient_email, RECIPIENT);
    assert.equal(DB.row.organization_domain, "gmail.com");
    assert.match(DB.row.record_id, /^VERQIVIA-OTP-QA-/);
    assert.equal(DB.row.status, "SENT");
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].to, [RECIPIENT]);
    assert.match(messages[0].subject, /private OTP test link/i);
    assert.match(messages[0].text, /not a company invitation/i);

    const linkMatch = /https:\/\/verqivia\.ir\/company-review\.html#request_id=([0-9a-f-]+)&token=([A-Za-z0-9_-]+)/.exec(messages[0].text);
    assert.ok(linkMatch, "the private link should be sent to the configured test mailbox");
    const requestId = linkMatch[1];
    const token = linkMatch[2];
    assert.equal(startedBody.data.request_id, requestId);
    assert.equal(JSON.stringify(startedBody).includes(token), false, "the secret invitation token must not be returned by the admin API");

    const details = await handleRequest(new Request("https://worker.example/v1/company-review/details", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ request_id: requestId, token })
    }), env);
    assert.equal(details.status, 200);
    const detailsBody = await details.json();
    assert.match(detailsBody.data.scope_notice, /not an endorsement/i);
    assert.equal(detailsBody.data.organization_domain, "gmail.com");

    const wrongMailbox = await handleRequest(new Request("https://worker.example/v1/company-review/send-code", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ request_id: requestId, token, reviewer_email: "another@gmail.com" })
    }), env);
    assert.equal(wrongMailbox.status, 403);
    assert.equal((await wrongMailbox.json()).code, "OTP_QA_RECIPIENT_RESTRICTED");
    assert.equal(messages.length, 1, "no code email is sent to any other Gmail mailbox");

    const sendCode = await handleRequest(new Request("https://worker.example/v1/company-review/send-code", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ request_id: requestId, token, reviewer_email: RECIPIENT })
    }), env);
    assert.equal(sendCode.status, 200);
    assert.equal(messages.length, 2);
    assert.deepEqual(messages[1].to, [RECIPIENT]);
    const codeMatch = /one-time VERQIVIA review code is (\d{8})/.exec(messages[1].text);
    assert.ok(codeMatch, "the OTP email should contain an eight-digit code");
    const code = codeMatch[1];

    const submit = await handleRequest(new Request("https://worker.example/v1/company-review/respond", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        request_id: requestId, token, code,
        reviewer_name: "Synthetic QA Reviewer", reviewer_role: "QA test",
        authority_declared: false,
        responses: [{ claim_id: "CLM-OTP-QA-1", decision: "unable" }]
      })
    }), env);
    assert.equal(submit.status, 200);
    assert.equal(DB.row.status, "RESPONSE_RECEIVED_UNVERIFIED");
    assert.equal(DB.row.otp_hash, null);
    assert.equal(DB.events.some((event) => event.params[1] === "SYNTHETIC_OTP_TEST_CREATED"), true);
    assert.equal(DB.events.some((event) => event.params[1] === "RESPONSE_RECEIVED_UNVERIFIED"), true);
    assert.notEqual(DB.row.status, "COMPANY_CONFIRMED");

    const duplicate = await handleRequest(postJson("/v1/admin/company-review/otp-test", {}), env);
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).code, "OTP_QA_ALREADY_ACTIVE");
    assert.equal(messages.length, 2, "duplicate starts must not send additional messages");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
