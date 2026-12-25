import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../workers/company-review/index.mjs";

const ORG_SECRET = "organization-workspace-test-pepper-with-at-least-thirty-two-characters";
const OWNER_EMAIL = "owner@example.test";

class OrganizationRegistrationD1 {
  constructor() {
    this.organizations = new Map();
    this.users = new Map();
    this.challenges = new Map();
    this.sessions = new Map();
    this.identities = new Map();
    this.evidence = new Map();
    this.events = new Map();
    this.procedures = new Map();
    this.identityAudit = [];
    this.organizationAudit = [];
    this.rateLimits = new Map();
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
        if (statement.startsWith("SELECT request_count FROM verqivia_org_rate_limits")) {
          return { request_count: db.rateLimits.get(p[0])?.request_count || 0 };
        }
        if (statement.startsWith("SELECT * FROM verqivia_organizations WHERE domain=")) {
          return structuredClone(db.organizations.get(p[0]) || null);
        }
        if (statement.startsWith("SELECT * FROM verqivia_organizations WHERE organization_id=")) {
          return structuredClone([...db.organizations.values()].find((row) => row.organization_id === p[0]) || null);
        }
        if (statement.startsWith("SELECT challenge_id,created_at,expires_at FROM verqivia_org_auth_challenges")) {
          return null;
        }
        if (statement.startsWith("SELECT * FROM verqivia_org_auth_challenges WHERE challenge_id=")) {
          const row = db.challenges.get(p[0]);
          return row && row.purpose === p[1] ? structuredClone(row) : null;
        }
        if (statement.startsWith("SELECT nothing_id FROM verqivia_identities")) {
          return db.identities.has(p[0]) ? { nothing_id: p[0] } : null;
        }
        if (statement.startsWith("SELECT evidence_id FROM verqivia_evidence")) {
          return db.evidence.has(p[0]) ? { evidence_id: p[0] } : null;
        }
        if (statement.startsWith("SELECT event_id FROM verqivia_verification_events")) {
          return db.events.has(p[0]) ? { event_id: p[0] } : null;
        }
        throw new Error("Unexpected D1 first() query: " + statement);
      },
      async run() {
        const statement = this.sql.replace(/\s+/g, " ").trim();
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
        if (statement.startsWith("INSERT INTO verqivia_org_auth_challenges")) {
          const row = {
            challenge_id: p[0], organization_id: p[1], user_id: p[2],
            invitation_id: p[3], email: p[4], purpose: p[5], otp_hash: p[6],
            expires_at: p[7], attempts: 0, used_at: null,
            redeemed_by_session_hash: null, created_at: p[8]
          };
          db.challenges.set(row.challenge_id, row);
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE verqivia_organizations SET state='PENDING_OWNER'")) {
          const row = [...db.organizations.values()].find((item) => item.organization_id === p[3]);
          if (!row || row.state !== "PENDING_DNS") return { meta: { changes: 0 } };
          Object.assign(row, { state: "PENDING_OWNER", domain_verified_at: p[0], domain_observation_hash: p[1], updated_at: p[2] });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("UPDATE verqivia_organizations SET domain_observation_hash=")) {
          const row = [...db.organizations.values()].find((item) => item.organization_id === p[2]);
          if (!row) return { meta: { changes: 0 } };
          Object.assign(row, { domain_observation_hash: p[0], updated_at: p[1] });
          return { meta: { changes: 1 } };
        }
        if (statement.startsWith("DELETE FROM verqivia_org_")) return { meta: { changes: 0 } };
        if (statement.startsWith("DELETE FROM verqivia_organizations")) return { meta: { changes: 0 } };
        if (statement.startsWith("UPDATE verqivia_org_invitations SET status='EXPIRED'")) return { meta: { changes: 0 } };
        throw new Error("Unexpected D1 run() statement: " + statement);
      },
      async batch(statements) {
        return db.batch(statements);
      }
    };
  }

  async batch(statements) {
    const results = [];
    for (const statement of statements) {
      const sql = statement.sql.replace(/\s+/g, " ").trim();
      const p = statement.params;
      const hasRedeemedChallenge = (id, usedAt, redemptionHash) => {
        const row = this.challenges.get(id);
        return !!row && row.used_at === usedAt && row.redeemed_by_session_hash === redemptionHash;
      };

      if (sql.startsWith("UPDATE verqivia_org_auth_challenges SET used_at=?,redeemed_by_session_hash=?")) {
        const row = this.challenges.get(p[2]);
        const ok = row && !row.used_at && row.attempts < 5 &&
          Date.parse(row.expires_at) > Date.parse(p[3]) && row.otp_hash === p[4];
        if (ok) {
          row.used_at = p[0];
          row.redeemed_by_session_hash = p[1];
        }
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }

      if (sql.startsWith("UPDATE verqivia_org_auth_challenges SET attempts=attempts+1")) {
        const row = this.challenges.get(p[0]);
        const ok = row && !row.used_at && row.attempts === p[1] && row.attempts < 5;
        if (ok) row.attempts += 1;
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }

      if (sql.startsWith("INSERT INTO verqivia_org_audit") && sql.includes("'AUTH_CODE_REJECTED'")) {
        const row = this.challenges.get(p[5]);
        const priorMutationSucceeded = Number(results.at(-1)?.meta?.changes || 0) === 1;
        const ok = priorMutationSucceeded && row && !row.used_at && row.attempts === p[6];
        if (ok) this.organizationAudit.push({
          organization_id: p[0],
          actor_user_id: p[1],
          action: "AUTH_CODE_REJECTED",
          target_id: p[2],
          details_json: p[3],
          occurred_at: p[4]
        });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }

      if (sql.startsWith("INSERT INTO verqivia_identities")) {
        const ok = hasRedeemedChallenge(p[6], p[7], p[8]);
        if (ok) this.identities.set(p[0], {
          nothing_id: p[0], identity_json: p[1],
          record_metadata_json: p[2], profile_metadata_json: p[3],
          revision: 1, created_at: p[4], updated_at: p[5]
        });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_evidence")) {
        const ok = hasRedeemedChallenge(p[3], p[4], p[5]);
        if (ok) this.evidence.set(p[0], { evidence_id: p[0], record_json: p[1], created_at: p[2] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT OR IGNORE INTO verqivia_procedures")) {
        const ok = hasRedeemedChallenge(p[4], p[5], p[6]);
        if (ok && !this.procedures.has(p[0] + "@@" + p[1])) this.procedures.set(p[0] + "@@" + p[1], { record_json: p[2], created_at: p[3] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_verification_events")) {
        const ok = hasRedeemedChallenge(p[5], p[6], p[7]);
        if (ok) this.events.set(p[0], { event_id: p[0], nothing_id: p[1], record_json: p[2], occurred_at: p[3], created_at: p[4] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("UPDATE verqivia_organizations SET state='ACTIVE'")) {
        const row = [...this.organizations.values()].find((item) => item.organization_id === p[2]);
        const ok = row && row.state === "PENDING_OWNER" && hasRedeemedChallenge(p[3], p[4], p[5]);
        if (ok) Object.assign(row, { state: "ACTIVE", nothing_id: p[0], updated_at: p[1] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_org_users")) {
        const ok = hasRedeemedChallenge(p[6], p[7], p[8]);
        if (ok) this.users.set(p[0], { user_id: p[0], organization_id: p[1], email: p[2], display_name: p[3], role: "OWNER", status: "ACTIVE", created_at: p[4], updated_at: p[5] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_identity_audit")) {
        const ok = hasRedeemedChallenge(p[4], p[5], p[6]);
        if (ok) this.identityAudit.push({ nothing_id: p[0], revision: p[1], actor: p[2], action: "CREATED", identity_sha256: p[3], occurred_at: p[4] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_org_audit")) {
        const ok = hasRedeemedChallenge(p[5], p[6], p[7]);
        if (ok) this.organizationAudit.push({ organization_id: p[0], actor_user_id: p[1], action: "ORGANIZATION_REGISTERED", target_id: p[2], details_json: p[3], occurred_at: p[4] });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      if (sql.startsWith("INSERT INTO verqivia_org_sessions")) {
        const ok = hasRedeemedChallenge(p[6], p[7], p[8]);
        if (ok) this.sessions.set(p[0], { session_hash: p[0], user_id: p[1], organization_id: p[2], expires_at: p[3], created_at: p[4], last_seen_at: p[5], revoked_at: null });
        results.push({ meta: { changes: ok ? 1 : 0 } });
        continue;
      }
      throw new Error("Unexpected D1 batch statement: " + sql);
    }
    return results;
  }
}

function post(path, payload) {
  return new Request("https://worker.example" + path, {
    method: "POST",
    headers: {
      Origin: "https://verqivia.ir",
      "content-type": "application/json",
      "CF-Connecting-IP": "203.0.113.11"
    },
    body: JSON.stringify(payload)
  });
}

test("incorrect organization OTP attempts increment the limit and append an audit event atomically", async () => {
  const DB = new OrganizationRegistrationD1();
  const challengeId = "challenge-invalid-code";
  DB.challenges.set(challengeId, {
    challenge_id: challengeId,
    organization_id: "org-existing",
    user_id: "user-existing",
    invitation_id: null,
    email: OWNER_EMAIL,
    purpose: "LOGIN",
    otp_hash: "not-the-hash-of-the-supplied-code",
    expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    attempts: 0,
    used_at: null,
    redeemed_by_session_hash: null,
    created_at: new Date().toISOString()
  });
  const response = await handleRequest(post("/v1/organization/login/verify", {
    challenge_id: challengeId,
    code: "12345678"
  }), {
    DB,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true",
    NOTHING_COMPANY_REVIEW_SECRET: ORG_SECRET
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "ORGANIZATION_CODE_INVALID");
  assert.equal(DB.challenges.get(challengeId).attempts, 1);
  assert.equal(DB.organizationAudit.length, 1);
  assert.equal(DB.organizationAudit[0].action, "AUTH_CODE_REJECTED");
  assert.equal(DB.organizationAudit[0].target_id, challengeId);
});

test("a successful DNS and same-domain OTP flow creates one organization owner and a scoped identity record", async () => {
  const DB = new OrganizationRegistrationD1();
  const env = {
    DB,
    NOTHING_ORG_SELF_SERVICE_ENABLED: "true",
    NOTHING_COMPANY_REVIEW_SECRET: ORG_SECRET,
    RESEND_API_KEY: "re_test_only_not_a_real_key",
    NOTHING_EMAIL_FROM: "VERQIVIA <notifications@mail.verqivia.ir>"
  };
  const originalFetch = globalThis.fetch;
  let dnsValue = "";
  const messages = [];
  globalThis.fetch = async (url, init = {}) => {
    const target = String(url);
    if (target.startsWith("https://cloudflare-dns.com/dns-query")) {
      return new Response(JSON.stringify({
        Status: 0,
        Answer: [{ type: 16, data: '"' + dnsValue + '"' }]
      }), { status: 200, headers: { "content-type": "application/dns-json" } });
    }
    if (target === "https://api.resend.com/emails") {
      const body = JSON.parse(init.body);
      messages.push(body);
      return new Response(JSON.stringify({ id: "resend-mock-1" }), {
        status: 200, headers: { "content-type": "application/json" }
      });
    }
    throw new Error("Unexpected outbound request: " + target);
  };

  try {
    const started = await handleRequest(post("/v1/organization/registration/start", {
      organization_name: "Example Test Organization",
      domain: "example.test",
      owner_name: "Example Owner",
      owner_email: OWNER_EMAIL
    }), env);
    assert.equal(started.status, 200);
    const startBody = (await started.json()).data;
    assert.equal(startBody.status, "dns_challenge_required");
    assert.equal(startBody.record_name, "_verqivia-ownership.example.test");
    assert.equal(DB.organizations.get("example.test").state, "PENDING_DNS");
    dnsValue = startBody.record_value;

    const domainResponse = await handleRequest(post("/v1/organization/registration/verify-domain", {
      organization_id: startBody.organization_id
    }), env);
    assert.equal(domainResponse.status, 200);
    const domainBody = (await domainResponse.json()).data;
    assert.equal(domainBody.status, "domain_verified_code_sent");
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].to, [OWNER_EMAIL]);
    assert.match(messages[0].subject, /organization access code/i);
    assert.equal(DB.organizations.get("example.test").state, "PENDING_OWNER");
    assert.ok(DB.organizations.get("example.test").domain_observation_hash);

    const codeMatch = /one-time VERQIVIA organization access code is: (\d{8})/.exec(messages[0].text);
    assert.ok(codeMatch, "the owner email should contain an eight-digit one-time code");
    const code = codeMatch[1];

    const completed = await handleRequest(post("/v1/organization/registration/verify-code", {
      organization_id: startBody.organization_id,
      challenge_id: domainBody.challenge_id,
      code,
      owner_name: "Example Owner"
    }), env);
    assert.equal(completed.status, 200);
    const result = (await completed.json()).data;
    assert.equal(result.status, "organization_created");
    assert.equal(result.organization.domain, "example.test");
    assert.equal(result.organization.state, "ACTIVE");
    assert.equal(result.user.role, "OWNER");
    assert.equal(result.session.token_type, "Bearer");
    assert.equal(result.session.expires_in, 4 * 60 * 60);

    const organization = DB.organizations.get("example.test");
    assert.equal(organization.state, "ACTIVE");
    assert.equal(organization.nothing_id, result.organization.identity_id);
    const identity = JSON.parse(DB.identities.get(result.organization.identity_id).identity_json);
    assert.equal(identity.subject.name, "Example Test Organization");
    assert.equal(identity.claims.length, 1);
    assert.equal(identity.claims[0].status, "SOURCE-VERIFIED");
    assert.match(identity.claims[0].statement, /controls the DNS domain/);
    const evidence = JSON.parse(DB.evidence.get(identity.claims[0].source?.evidence_id || [...DB.evidence.keys()][0]).record_json);
    assert.equal(evidence.type, "domain_control");
    const event = JSON.parse(DB.events.get([...DB.events.keys()][0]).record_json);
    assert.equal(event.result.status, "SOURCE-VERIFIED");
    assert.match(event.result.scope, /does not establish legal entity status/);
    assert.equal(DB.users.get(result.user.user_id).role, "OWNER");
    assert.equal(DB.sessions.size, 1);
    assert.equal(DB.challenges.get(domainBody.challenge_id).used_at !== null, true);
    assert.ok(DB.challenges.get(domainBody.challenge_id).redeemed_by_session_hash);
    assert.equal(DB.organizationAudit[0].action, "ORGANIZATION_REGISTERED");
    assert.equal(DB.identityAudit.length, 1);
    assert.notEqual(DB.challenges.get(domainBody.challenge_id).otp_hash, code);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
