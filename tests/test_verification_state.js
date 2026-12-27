const test = require("node:test");
const assert = require("node:assert/strict");
const {
  deriveRecordState,
  deriveClaimStatusBadge,
  deriveValidityState,
  deriveEvidenceProvenance,
  deriveEvidenceFreshness
} = require("../site/assets/verification-state.js");

const verifiedClaim = (validityState, status = "SOURCE-VERIFIED") => ({
  status: "SELF-CLAIMED",
  current_verification: { status },
  validity: { state: validityState }
});

test("revocation takes precedence over claim freshness", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("CURRENT")], "REVOKED"),
    { label: "REVOKED", className: "status-bad" }
  );
});

test("a verified claim with a current validity window is summarized as current", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("CURRENT")], "NOT_REVOKED"),
    { label: "CURRENT CLAIMS", className: "status-ok" }
  );
});

test("only expired verified claims produce an expired record summary", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("EXPIRED"), verifiedClaim("EXPIRED")], "NOT_REVOKED"),
    { label: "VERIFICATION EXPIRED", className: "status-bad" }
  );
});

test("unbounded verified claims prevent a false all-expired summary", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("EXPIRED"), { status: "SOURCE-VERIFIED" }], "NOT_REVOKED"),
    { label: "FRESHNESS UNKNOWN", className: "status-warn" }
  );
});

test("mixed expired and future claims are not summarized as current", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("EXPIRED"), verifiedClaim("NOT_YET_VALID")], "NOT_REVOKED"),
    { label: "NO CURRENT VALID CLAIMS", className: "status-bad" }
  );
});

test("only future verified claims show that validity has not started", () => {
  assert.deepEqual(
    deriveRecordState([verifiedClaim("NOT_YET_VALID")], "NOT_REVOKED"),
    { label: "NOT YET VALID", className: "status-warn" }
  );
});

test("self-claimed records are not presented as verified", () => {
  assert.deepEqual(
    deriveRecordState([{ status: "SELF-CLAIMED" }], "NOT_REVOKED"),
    { label: "CLAIMS RECORDED", className: "status-neutral" }
  );
});

test("expired verified claim badge is not green", () => {
  assert.deepEqual(
    deriveClaimStatusBadge("SOURCE-VERIFIED", "EXPIRED"),
    { label: "SOURCE-VERIFIED", className: "status-bad" }
  );
});

test("verified claim without a time-bounded freshness window is a warning", () => {
  assert.deepEqual(
    deriveClaimStatusBadge("SOURCE-VERIFIED", "NOT_TIME_BOUNDED"),
    { label: "SOURCE-VERIFIED", className: "status-warn" }
  );
});

test("verified claim within its validity window retains a positive badge", () => {
  assert.deepEqual(
    deriveClaimStatusBadge("SOURCE-VERIFIED", "CURRENT"),
    { label: "SOURCE-VERIFIED", className: "status-ok" }
  );
});


test("domain-controlled source claims derive current, future, and expired state from their review window", () => {
  const claim = {
    valid_from: "2026-12-11T00:00:00Z",
    valid_until: "2027-01-10T00:00:00Z"
  };
  assert.equal(deriveValidityState(claim, new Date("2026-12-15T00:00:00Z")), "CURRENT");
  assert.equal(deriveValidityState(claim, new Date("2026-12-01T00:00:00Z")), "NOT_YET_VALID");
  assert.equal(deriveValidityState(claim, new Date("2027-01-10T00:00:00Z")), "EXPIRED");
});

test("source claims without a bounded review window do not imply freshness", () => {
  assert.equal(deriveValidityState({ status: "SOURCE-VERIFIED" }, new Date("2026-12-15T00:00:00Z")), "NOT_TIME_BOUNDED");
});


test("source attribution is complete only when title, publisher and access time are recorded", () => {
  const result = deriveEvidenceProvenance(
    ["EVD-1"],
    [{
      evidence_id: "EVD-1",
      source: {
        title: "Official register entry",
        publisher: "Public Registry",
        accessed_at: "2026-12-27T00:00:00Z"
      }
    }]
  );
  assert.equal(result.status, "PROVENANCE_COMPLETE");
  assert.equal(result.className, "status-neutral");
});

test("missing source attribution is a warning, not a change to claim truth", () => {
  const result = deriveEvidenceProvenance(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", source: { title: "Source title" } }]
  );
  assert.equal(result.status, "PROVENANCE_PARTIAL");
  assert.match(result.missingFields[0], /source.publisher/);
  assert.match(result.missingFields[0], /source.accessed_at/);
});

test("missing evidence records are not silently treated as complete", () => {
  const result = deriveEvidenceProvenance(["EVD-MISSING"], []);
  assert.equal(result.status, "UNRESOLVED");
  assert.equal(result.className, "status-warn");
});

test("claims without evidence are explicitly identified", () => {
  const result = deriveEvidenceProvenance([], []);
  assert.equal(result.status, "NO_EVIDENCE");
});


test("source freshness stays unassessed when the verification procedure has no explicit policy", () => {
  const result = deriveEvidenceFreshness(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", type: "web_page", source: { accessed_at: "2026-09-25T00:00:00Z" } }],
    {},
    new Date("2026-09-26T00:00:00Z")
  );
  assert.equal(result.state, "UNASSESSED");
  assert.equal(result.details[0].state, "POLICY_NOT_CONFIGURED");
});

test("procedure-specific source age limits mark old sources stale", () => {
  const result = deriveEvidenceFreshness(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", type: "web_page", source: { accessed_at: "2026-09-25T00:00:00Z" } }],
    { evidence_freshness: { web_page: { max_age_seconds: 3600 } } },
    new Date("2026-09-26T00:00:00Z")
  );
  assert.equal(result.state, "STALE");
  assert.equal(result.className, "status-warn");
});

test("procedure-specific source age limits can mark a source fresh", () => {
  const result = deriveEvidenceFreshness(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", type: "web_page", source: { accessed_at: "2026-09-25T00:00:00Z" } }],
    { evidence_freshness: { web_page: { max_age_seconds: 172800 } } },
    new Date("2026-09-26T00:00:00Z")
  );
  assert.equal(result.state, "FRESH");
});

test("missing and future source timestamps are not treated as fresh", () => {
  const policy = { evidence_freshness: { web_page: { max_age_seconds: 3600 } } };
  const missing = deriveEvidenceFreshness(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", type: "web_page", source: {} }],
    policy,
    new Date("2026-09-26T00:00:00Z")
  );
  assert.equal(missing.state, "UNKNOWN_TIMESTAMP");
  const future = deriveEvidenceFreshness(
    ["EVD-1"],
    [{ evidence_id: "EVD-1", type: "web_page", source: { accessed_at: "2026-09-27T00:00:00Z" } }],
    policy,
    new Date("2026-09-26T00:00:00Z")
  );
  assert.equal(future.state, "FUTURE_TIMESTAMP");
});
