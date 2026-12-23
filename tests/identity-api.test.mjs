import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest, validateIdentityRecord } from "../workers/company-review/index.mjs";

const ADMIN_TOKEN = "identity-api-test-admin-token-with-more-than-thirty-two-characters";

const identity = {
  nothing_id: "NTH-123456",
  version: "0.1",
  subject: { name: "Example Corporation", type: "business", website: "https://example.com" },
  claims: [{
    claim_id: "CLM-123456",
    statement: "Example Corporation publishes its official website at example.com.",
    status: "SELF-CLAIMED",
    valid_from: "2026-12-01T00:00:00Z",
    valid_until: "2027-01-01T00:00:00Z"
  }],
  revocation: { status: "NOT_REVOKED" }
};

const evidence = {
  evidence_id: "EVD-123456",
  version: "0.1",
  type: "web_page",
  source: { reference: "https://example.com", title: "Official website", publisher: "Example Corporation" },
  collected_at: "2026-12-20T00:00:00Z",
  integrity: { method: "none" }
};

const procedure = {
  id: "NOTHING-BASIC-SOURCE-CHECK",
  version: "0.1",
  title: "Basic Source Check",
  status: "ACTIVE",
  allowed_results: ["SOURCE-VERIFIED", "NOT-VERIFIED", "INCONCLUSIVE"],
  requires_evidence: true
};

const event = {
  event_id: "VER-123456",
  version: "0.1",
  occurred_at: "2026-12-20T00:00:00Z",
  subject: "NTH-123456",
  claim_id: "CLM-123456",
  procedure: { id: procedure.id, version: procedure.version },
  verifier: { type: "human", identifier: "VERQIVIA reviewer" },
  evidence: ["EVD-123456"],
  result: { status: "SOURCE-VERIFIED", scope: "The public page was checked as the source for this exact website claim." }
};

class IdentityReadD1 {
  constructor() {
    this.identity = {
      nothing_id: identity.nothing_id,
      identity_json: JSON.stringify(identity),
      record_metadata_json: JSON.stringify({ classification: "public_source_research", notice: "Independent research only." }),
      profile_metadata_json: JSON.stringify({ identifiers: [{ system: "TEST", value: "123" }], domains: [], relationships: [], disclaimer: "Test profile." }),
      revision: 1,
      created_at: "2026-12-20T00:00:00Z",
      updated_at: "2026-12-20T00:00:00Z"
    };
    this.events = [{ event_id: event.event_id, record_json: JSON.stringify(event), occurred_at: event.occurred_at }];
    this.evidence = { [evidence.evidence_id]: { record_json: JSON.stringify(evidence), created_at: "2026-12-20T00:00:00Z" } };
    this.procedures = { [procedure.id + "@@" + procedure.version]: { record_json: JSON.stringify(procedure), created_at: "2026-12-20T00:00:00Z" } };
    this.proofs = [];
    this.registry = null;
  }

  prepare(sql) {
    const db = this;
    return {
      params: [],
      bind(...params) { this.params = params; return this; },
      async first() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("SELECT nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at FROM verqivia_identities")) {
          return p[0] === db.identity.nothing_id ? structuredClone(db.identity) : null;
        }
        if (statement.includes("FROM verqivia_issuer_registry")) return db.registry ? { record_json: JSON.stringify(db.registry) } : null;
        if (statement.startsWith("SELECT record_json,created_at FROM verqivia_evidence")) return db.evidence[p[0]] ? structuredClone(db.evidence[p[0]]) : null;
        if (statement.startsWith("SELECT record_json,created_at FROM verqivia_procedures")) return db.procedures[p[0] + "@@" + p[1]] ? structuredClone(db.procedures[p[0] + "@@" + p[1]]) : null;
        if (statement.startsWith("SELECT nothing_id,record_json,created_at FROM verqivia_proofs")) {
          const row = db.proofs.find((item) => item.envelope_id === p[0]);
          return row ? structuredClone(row) : null;
        }
        throw new Error("Unexpected D1 first() query: " + statement);
      },
      async all() {
        const statement = sql.replace(/\s+/g, " ").trim();
        const p = this.params;
        if (statement.startsWith("SELECT event_id,record_json,occurred_at FROM verqivia_verification_events")) {
          return { results: p[0] === db.identity.nothing_id ? structuredClone(db.events) : [] };
        }
        if (statement.startsWith("SELECT envelope_id,record_json,created_at FROM verqivia_proofs")) {
          return { results: structuredClone(db.proofs.filter((item) => item.nothing_id === p[0])) };
        }
        throw new Error("Unexpected D1 all() query: " + statement);
      }
    };
  }
}

function get(path, origin = "https://verqivia.ir") {
  return new Request("https://worker.example" + path, { headers: { Origin: origin } });
}

test("identity validator requires unique, correctly structured VERQIVIA claim IDs", () => {
  assert.equal(validateIdentityRecord(identity).identityId, "NTH-123456");
  const duplicate = structuredClone(identity);
  duplicate.claims.push({ ...duplicate.claims[0], statement: "Duplicate claim" });
  assert.throws(() => validateIdentityRecord(duplicate), /unique/);
  const invalid = structuredClone(identity);
  invalid.claims[0].status = "COMPANY_CONFIRMED";
  assert.throws(() => validateIdentityRecord(invalid), /unsupported status/);
});

test("persistent identity, event, evidence, procedure and profile GET routes return D1 data", async () => {
  const DB = new IdentityReadD1();
  const env = { DB };
  const identityResponse = await handleRequest(get("/v1/identity/NTH-123456"), env);
  assert.equal(identityResponse.status, 200);
  assert.equal(identityResponse.headers.get("access-control-allow-origin"), "https://verqivia.ir");
  const identityBody = await identityResponse.json();
  assert.equal(identityBody.data.id, "NTH-123456");
  assert.equal(identityBody.data.recordMetadata.classification, "public_source_research");
  assert.equal(identityBody.data.claims[0].status, "SOURCE-VERIFIED");
  assert.equal(identityBody.data.claims[0].current_verification.event_id, "VER-123456");
  assert.equal(identityBody.meta.demo, false);

  const eventsResponse = await handleRequest(get("/v1/identity/NTH-123456/verification-events"), env);
  assert.equal(eventsResponse.status, 200);
  const eventsBody = await eventsResponse.json();
  assert.equal(eventsBody.data.events.length, 1);
  assert.equal(eventsBody.data.events[0].id, "VER-123456");

  const evidenceResponse = await handleRequest(get("/v1/evidence/EVD-123456"), env);
  assert.equal(evidenceResponse.status, 200);
  assert.equal((await evidenceResponse.json()).data.evidence_id, "EVD-123456");

  const procedureResponse = await handleRequest(get("/v1/procedures/NOTHING-BASIC-SOURCE-CHECK/0.1"), env);
  assert.equal(procedureResponse.status, 200);
  assert.equal((await procedureResponse.json()).data.id, "NOTHING-BASIC-SOURCE-CHECK");

  const profileResponse = await handleRequest(get("/v1/identity/NTH-123456/profile"), env);
  assert.equal(profileResponse.status, 200);
  const profile = (await profileResponse.json()).data;
  assert.equal(profile.profile_type, "VERQIVIA-PORTABLE-VERIFICATION-PROFILE");
  assert.equal(profile.verqivia_id, "NTH-123456");
  assert.equal(profile.claims[0].status, "SOURCE-VERIFIED");
  assert.equal(profile.verification.evidence_count, 1);
});

test("identity writes are administrator-only and public reads reject unknown IDs", async () => {
  const DB = new IdentityReadD1();
  const env = { DB, NOTHING_COMPANY_REVIEW_ADMIN_TOKEN: ADMIN_TOKEN };
  const unauthorised = await handleRequest(new Request("https://worker.example/v1/admin/identity/bundle", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity })
  }), env);
  assert.equal(unauthorised.status, 403);
  const missing = await handleRequest(get("/v1/identity/NTH-999999"), env);
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, "NOT_FOUND");
});
