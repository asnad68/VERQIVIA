(function attachVerificationState(root, factory) {
  "use strict";

  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.VERQIVIA_VERIFICATION_STATE = api;
  }
})(typeof window !== "undefined" ? window : globalThis, function createVerificationState() {
  "use strict";

  const VERIFIED_STATUSES = new Set(["VERIFIED", "SOURCE-VERIFIED"]);

  function deriveValidityState(claim, atTime = new Date()) {
    const fromValue = claim?.valid_from || claim?.validity?.valid_from;
    const untilValue = claim?.valid_until || claim?.validity?.valid_until;
    if (!fromValue && !untilValue) {
      return claim?.validity?.state || "NOT_TIME_BOUNDED";
    }

    const now = atTime instanceof Date ? atTime : new Date(atTime);
    if (Number.isNaN(now.getTime())) return "NOT_TIME_BOUNDED";
    const from = fromValue ? new Date(fromValue) : null;
    const until = untilValue ? new Date(untilValue) : null;
    if ((from && Number.isNaN(from.getTime())) || (until && Number.isNaN(until.getTime()))) {
      return "NOT_TIME_BOUNDED";
    }
    if (from && now < from) return "NOT_YET_VALID";
    if (until && now >= until) return "EXPIRED";
    if (until && (!from || now >= from)) return "CURRENT";
    return "NOT_TIME_BOUNDED";
  }

  function deriveRecordState(claims, revocationStatus) {
    if (revocationStatus === "REVOKED") {
      return { label: "REVOKED", className: "status-bad" };
    }

    const verifiedClaims = (Array.isArray(claims) ? claims : []).filter((claim) => {
      const status =
        claim?.current_verification?.status ||
        claim?.status ||
        claim?.recorded_status ||
        "UNKNOWN";
      return VERIFIED_STATUSES.has(status);
    });

    if (verifiedClaims.length === 0) {
      return { label: "CLAIMS RECORDED", className: "status-neutral" };
    }

    const states = verifiedClaims.map((claim) => deriveValidityState(claim));
    if (states.includes("CURRENT")) {
      return { label: "CURRENT CLAIMS", className: "status-ok" };
    }

    if (states.every((state) => state === "EXPIRED")) {
      return { label: "VERIFICATION EXPIRED", className: "status-bad" };
    }

    if (states.every((state) => state === "NOT_YET_VALID")) {
      return { label: "NOT YET VALID", className: "status-warn" };
    }

    if (states.some((state) => state === "NOT_TIME_BOUNDED")) {
      return { label: "FRESHNESS UNKNOWN", className: "status-warn" };
    }

    if (states.every((state) => state === "EXPIRED" || state === "NOT_YET_VALID")) {
      return { label: "NO CURRENT VALID CLAIMS", className: "status-bad" };
    }

    return { label: "FRESHNESS UNKNOWN", className: "status-warn" };
  }

  function deriveEvidenceProvenance(evidenceIds, evidenceRecords) {
    const ids = [...new Set(Array.isArray(evidenceIds) ? evidenceIds : [])];
    if (ids.length === 0) {
      return {
        status: "NO_EVIDENCE",
        label: "NO EVIDENCE",
        className: "status-neutral",
        missingFields: []
      };
    }

    const records = new Map(
      (Array.isArray(evidenceRecords) ? evidenceRecords : []).map((record) => [
        record?.evidence_id || record?.id,
        record
      ])
    );
    const missingFields = [];
    let completeCount = 0;

    for (const id of ids) {
      const record = records.get(id);
      if (!record) {
        missingFields.push(id + ": evidence_record");
        continue;
      }
      const source = record.source || {};
      const absent = ["title", "publisher", "accessed_at"].filter((field) => {
        return typeof source[field] !== "string" || source[field].trim().length === 0;
      });
      if (absent.length) {
        missingFields.push(
          id + ": " + absent.map((field) => "source." + field).join(", ")
        );
      } else {
        completeCount += 1;
      }
    }

    const unresolved = missingFields.some((item) => item.endsWith("evidence_record"));
    const status = unresolved
      ? "UNRESOLVED"
      : completeCount === ids.length
        ? "PROVENANCE_COMPLETE"
        : "PROVENANCE_PARTIAL";
    return {
      status,
      label: status === "PROVENANCE_COMPLETE"
        ? "ATTRIBUTION DETAILS COMPLETE"
        : status === "PROVENANCE_PARTIAL"
          ? "ATTRIBUTION DETAILS INCOMPLETE"
          : "EVIDENCE REFERENCE UNRESOLVED",
      className: status === "PROVENANCE_COMPLETE" ? "status-neutral" : "status-warn",
      missingFields
    };
  }

  function deriveEvidenceFreshness(evidenceIds, evidenceRecords, procedure, atTime = new Date()) {
    const ids = [...new Set(Array.isArray(evidenceIds) ? evidenceIds : [])];
    if (ids.length === 0) {
      return { state: "NO_EVIDENCE", label: "NO CURRENT EVIDENCE", className: "status-neutral", details: [] };
    }
    const records = new Map(
      (Array.isArray(evidenceRecords) ? evidenceRecords : []).map((record) => [
        record?.evidence_id || record?.id, record
      ])
    );
    const policy = procedure?.evidence_freshness || {};
    const now = atTime instanceof Date ? atTime : new Date(atTime);
    if (Number.isNaN(now.getTime())) {
      return { state: "UNASSESSED", label: "FRESHNESS TIME UNAVAILABLE", className: "status-neutral", details: [] };
    }
    const details = ids.map((id) => {
      const record = records.get(id);
      if (!record) return { evidence_id: id, state: "UNRESOLVED" };
      const rule = policy[record.type];
      const accessed = record.source?.accessed_at;
      if (typeof accessed === "string" && !Number.isNaN(new Date(accessed).getTime()) && new Date(accessed).getTime() > now.getTime()) {
        return { evidence_id: id, state: "FUTURE_TIMESTAMP", accessed_at: accessed, age_seconds: -1 };
      }
      if (!rule || !Number.isSafeInteger(rule.max_age_seconds) || rule.max_age_seconds < 1) {
        return { evidence_id: id, state: "POLICY_NOT_CONFIGURED", accessed_at: accessed || null };
      }
      if (typeof accessed !== "string" || Number.isNaN(new Date(accessed).getTime())) {
        return { evidence_id: id, state: "UNKNOWN_TIMESTAMP" };
      }
      const age = Math.floor((now.getTime() - new Date(accessed).getTime()) / 1000);
      return {
        evidence_id: id,
        state: age > rule.max_age_seconds ? "STALE" : "FRESH",
        accessed_at: accessed,
        age_seconds: age,
        max_age_seconds: rule.max_age_seconds
      };
    });
    const states = details.map((item) => item.state);
    let state;
    if (states.includes("UNRESOLVED")) state = "UNRESOLVED";
    else if (states.includes("STALE")) state = "STALE";
    else if (states.includes("FUTURE_TIMESTAMP")) state = "FUTURE_TIMESTAMP";
    else if (states.includes("UNKNOWN_TIMESTAMP")) state = "UNKNOWN_TIMESTAMP";
    else if (states.every((item) => item === "FRESH")) state = "FRESH";
    else if (states.every((item) => item === "POLICY_NOT_CONFIGURED")) state = "UNASSESSED";
    else state = "PARTIALLY_ASSESSED";
    const labels = {
      NO_EVIDENCE: "NO CURRENT EVIDENCE",
      UNASSESSED: "NO FRESHNESS POLICY",
      FRESH: "SOURCE AGE WITHIN POLICY",
      STALE: "SOURCE RECHECK REQUIRED",
      PARTIALLY_ASSESSED: "FRESHNESS PARTLY ASSESSED",
      UNKNOWN_TIMESTAMP: "SOURCE TIME MISSING",
      FUTURE_TIMESTAMP: "SOURCE TIME IN FUTURE",
      UNRESOLVED: "EVIDENCE UNRESOLVED"
    };
    return {
      state,
      label: labels[state],
      className: state === "STALE" || state === "UNKNOWN_TIMESTAMP" || state === "FUTURE_TIMESTAMP" || state === "UNRESOLVED"
        ? "status-warn" : "status-neutral",
      details
    };
  }

  function deriveClaimStatusBadge(status, validityState) {
    if (VERIFIED_STATUSES.has(status)) {
      if (validityState === "EXPIRED") {
        return { label: status, className: "status-bad" };
      }
      if (validityState !== "CURRENT") {
        return { label: status, className: "status-warn" };
      }
      return { label: status, className: "status-ok" };
    }

    if (status === "SELF-CLAIMED" || status === "INCONCLUSIVE") {
      return { label: status, className: "status-warn" };
    }
    if (status === "REVOKED" || status === "NOT-VERIFIED") {
      return { label: status, className: "status-bad" };
    }
    return { label: status || "UNKNOWN", className: "status-neutral" };
  }

  return Object.freeze({
    deriveRecordState,
    deriveClaimStatusBadge,
    deriveValidityState,
    deriveEvidenceProvenance,
    deriveEvidenceFreshness
  });
});
