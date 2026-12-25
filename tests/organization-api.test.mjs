import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../workers/company-review/index.mjs";

class OrgD1 {
  constructor() {
    this.organizations = new Map();
    this.rateLimits = new Map();
    this.users = [];
    this.sentMessages = [];
    this.cleanupPasses = 0;
    this.loginUser = null;
    this.authChallenges = new Map();
  }

  prepare(sql) {
    const db = this;
    return {
      params: [],
      bind(...params) { this.params = params; return this; },
      async first() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("SELECT request_count FROM verqivia_org_rate_limits")) {
          const row = db.rateLimits.get(p[0]);
          return row ? { request_count: row.request_count } : { request_count: 0 };
        }
        if (statement.startsWith("SELECT * FROM verqivia_organizations WHERE domain=")) {
          return structuredClone(db.organizations.get(p[0]) || null);
        }
        if (statement.startsWith("SELECT * FROM verqivia_organizations WHERE organization_id=")) {
          for (const row of db.organizations.values()) if (row.organization_id === p[0]) return structuredClone(row);
          return null;
        }
        if (statement.startsWith("SELECT u.user_id,u.organization_id,u.email FROM verqivia_org_users")) {
          return db.loginUser && db.loginUser.email === p[0] ? structuredClone(db.loginUser) : null;
        }
        if (statement.startsWith("SELECT challenge_id,created_at,expires_at FROM verqivia_org_auth_challenges")) return null;
        throw new Error("Unexpected D1 first() statement: " + statement);
      },
      async run() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("INSERT INTO verqivia_org_rate_limits") &&
            statement.includes("window_started_at=excluded.window_started_at")) {
          const old = db.rateLimits.get(p[0]);
          if (old && old.window_started_at > p[2]) return { meta: { changes: 0 } };
          db.rateLimits.set(p[0], { window_started_at: p[1], request_count: 0 });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("INSERT INTO verqivia_org_rate_limits")) {
          const old = db.rateLimits.get(p[0]);
          const reset = old && old.window_started_at <= p[2];
          db.rateLimits.set(p[0], {
            window_started_at: reset ? p[1] : old?.window_started_at || p[1],
            request_count: reset ? 1 : (old?.request_count || 0) + 1
          });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("INSERT INTO verqivia_organizations")) {
          const row = {
            organization_id: p[0], organization_name: p[1], domain: p[2],
            owner_email: p[3], state: "PENDING_DNS", domain_challenge_hash: p[4],
            domain_challenge_expires_at: p[5], domain_verified_at: null,
            domain_observation_hash: null, nothing_id: null, created_at: p[6], updated_at: p[7]
          };
          db.organizations.set(row.domain, row);
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE verqivia_organizations SET organization_name=")) {
          const row = [...db.organizations.values()].find((item) => item.organization_id === p[4]);
          if (row) Object.assign(row, { organization_name: p[0], domain_challenge_hash: p[1], domain_challenge_expires_at: p[2], updated_at: p[3] });
          return { meta: { changes: row ? 1 : 0 } };
        }
        if (statement.startsWith("INSERT INTO verqivia_org_auth_challenges")) {
          db.authChallenges.set(p[0], {
            challenge_id: p[0], organization_id: p[1], user_id: p[2],
            invitation_id: p[3], email: p[4], purpose: p[5], otp_hash: p[6],
            expires_at: p[7], attempts: 0, used_at: null, created_at: p[8]
          });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE verqivia_org_auth_challenges SET used_at=")) {
          const row = db.authChallenges.get(p[1]);
          if (row && !row.used_at) {
            row.used_at = p[0];
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
        if (statement.startsWith("UPDATE verqivia_org_rate_limits")) return { meta: { changes: 1 } };
        if (statement.startsWith("DELETE FROM verqivia_org_auth_challenges")) { db.cleanupPasses += 1; return { meta: { changes: 0 } }; }
        if (statement.startsWith("DELETE FROM verqivia_org_")) return { meta: { changes: 0 } };
        if (statement.startsWith("DELETE FROM verqivia_organizations")) return { meta: { changes: 0 } };
        if (statement.startsWith("UPDATE verqivia_org_invitations SET status='EXPIRED'")) return { meta: { changes: 0 } };
        throw new Error("Unexpected D1 run() statement: " + statement);
      }
    };
  }
}

function request(path, method = "POST", payload = {}, origin = "https://verqivia.ir") {
  return new Request("https://worker.example" + path, {
    method,
    headers: { Origin: origin, "content-type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
    body: method === "GET" ? undefined : JSON.stringify(payload)
  });
}

test("organization public write routes enforce a per-IP global limit across caller-controlled emails and domains", async () => {
  const DB = new OrgD1();
  const env = {
    DB,
    NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters",
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
  };
  let lastResponse;
  for (let index = 0; index < 61; index += 1) {
    const domain = "company" + index + ".example.com";
    lastResponse = await handleRequest(request("/v1/organization/registration/start", "POST", {
      organization_name: "Example Company " + index,
      domain,
      owner_name: "Example Owner",
      owner_email: "owner@" + domain
    }), env);
    if (index < 60) assert.equal(lastResponse.status, 200);
  }
  assert.equal(lastResponse.status, 429);
  assert.equal((await lastResponse.json()).code, "ORGANIZATION_RATE_LIMITED");
  assert.equal(DB.organizations.size, 60);
  assert.equal(DB.cleanupPasses, 1, "cleanup work should be claimed once during the six-hour window");
});

test("organization registration rejects public mailbox provider domains", async () => {
  const response = await handleRequest(request("/v1/organization/registration/start", "POST", {
    organization_name: "Example",
    domain: "gmail.com",
    owner_name: "Example Owner",
    owner_email: "owner@gmail.com"
  }), { DB: new OrgD1(), NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters", NOTHING_ORG_SELF_SERVICE_ENABLED: "true" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "ORGANIZATION_DOMAIN_REQUIRED");
});

test("organization registration requires the owner mailbox to match the exact domain", async () => {
  const response = await handleRequest(request("/v1/organization/registration/start", "POST", {
    organization_name: "Example",
    domain: "example.com",
    owner_name: "Example Owner",
    owner_email: "owner@gmail.com"
  }), { DB: new OrgD1(), NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters", NOTHING_ORG_SELF_SERVICE_ENABLED: "true" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "EMAIL_DOMAIN_MISMATCH");
});

test("organization registration issues only a TXT challenge and leaves the organization unverified", async () => {
  const DB = new OrgD1();
  const response = await handleRequest(request("/v1/organization/registration/start", "POST", {
    organization_name: "Example Corporation",
    domain: "example.com",
    owner_name: "Example Owner",
    owner_email: "owner@example.com"
  }), {
    DB,
    NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters",
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
  });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.data.status, "dns_challenge_required");
  assert.equal(body.data.record_type, "TXT");
  assert.equal(body.data.record_name, "_verqivia-ownership.example.com");
  assert.match(body.data.record_value, /^verqivia-domain-verification=/);
  const row = DB.organizations.get("example.com");
  assert.equal(row.state, "PENDING_DNS");
  assert.equal(row.domain_verified_at, null);
  assert.equal(row.nothing_id, null);
});

test("a missing or incorrect DNS TXT response does not send an owner code or activate an organization", async () => {
  const DB = new OrgD1();
  const start = await handleRequest(request("/v1/organization/registration/start", "POST", {
    organization_name: "Example Corporation",
    domain: "example.com",
    owner_name: "Example Owner",
    owner_email: "owner@example.com"
  }), {
    DB,
    NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters",
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
  });
  const challenge = (await start.json()).data;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    Status: 0, Answer: [{ type: 16, data: '"verqivia-domain-verification=wrong-value"' }]
  }), { status: 200, headers: { "content-type": "application/dns-json" } });
  try {
    const response = await handleRequest(request("/v1/organization/registration/verify-domain", "POST", {
      organization_id: challenge.organization_id
    }), {
      DB,
      NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters",
      NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "DNS_CHALLENGE_NOT_FOUND");
    assert.equal(DB.organizations.get("example.com").state, "PENDING_DNS");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("login start uses the same response shape for existing and unknown organization emails", async () => {
  const secret = "test-secret-with-more-than-thirty-two-characters";
  const unknownDB = new OrgD1();
  const unknownResponse = await handleRequest(request("/v1/organization/login/start", "POST", {
    email: "unknown@example.com"
  }), {
    DB: unknownDB,
    NOTHING_COMPANY_REVIEW_SECRET: secret,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
  });
  assert.equal(unknownResponse.status, 200);
  const unknownBody = await unknownResponse.json();
  assert.equal(unknownBody.data.status, "code_sent_if_account_exists");
  assert.equal(typeof unknownBody.data.challenge_id, "string");

  const existingDB = new OrgD1();
  existingDB.loginUser = {
    user_id: "user-1",
    organization_id: "org-1",
    email: "owner@example.com"
  };
  // No email provider is configured in this test, so challenge creation follows the
  // same generic outward response path without sending a message or revealing the account.
  const existingResponse = await handleRequest(request("/v1/organization/login/start", "POST", {
    email: "owner@example.com"
  }), {
    DB: existingDB,
    NOTHING_COMPANY_REVIEW_SECRET: secret,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true"
  });
  assert.equal(existingResponse.status, 200);
  const existingBody = await existingResponse.json();
  assert.equal(existingBody.data.status, "code_sent_if_account_exists");
  assert.deepEqual(Object.keys(existingBody.data).sort(), Object.keys(unknownBody.data).sort());
  assert.equal(existingBody.data.message, unknownBody.data.message);
  assert.match(existingBody.data.email_hint, /^o\*\*\*@example\.com$/);
  assert.equal(existingDB.sentMessages.length, 0);
});

test("organization profile and session routes require an authenticated bearer session", async () => {
  const env = { DB: new OrgD1(), NOTHING_ORG_SELF_SERVICE_ENABLED: "true" };
  const session = await handleRequest(request("/v1/organization/session", "GET"), env);
  assert.equal(session.status, 401);
  assert.equal((await session.json()).code, "ORGANIZATION_AUTH_REQUIRED");
  const profile = await handleRequest(request("/v1/organization/profile", "POST", {
    expected_revision: 1,
    claims: []
  }), env);
  assert.equal(profile.status, 401);
  assert.equal((await profile.json()).code, "ORGANIZATION_AUTH_REQUIRED");
});

test("organization self-service fails closed when the feature flag is disabled", async () => {
  const response = await handleRequest(request("/v1/organization/registration/start", "POST", {
    organization_name: "Example",
    domain: "example.com",
    owner_name: "Owner",
    owner_email: "owner@example.com"
  }), { DB: new OrgD1(), NOTHING_COMPANY_REVIEW_SECRET: "test-secret-with-more-than-thirty-two-characters" });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "ORGANIZATION_SELF_SERVICE_DISABLED");
});
