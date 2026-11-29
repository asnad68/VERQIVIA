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

    const validityState = (claim) =>
      claim?.validity?.state || "NOT_TIME_BOUNDED";

    if (verifiedClaims.length === 0) {
      return { label: "CLAIMS RECORDED", className: "status-neutral" };
    }

    const states = verifiedClaims.map(validityState);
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

  return Object.freeze({ deriveRecordState });
});
