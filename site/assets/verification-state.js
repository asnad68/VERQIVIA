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

    if (verifiedClaims.some((claim) => validityState(claim) === "CURRENT")) {
      return { label: "CURRENT CLAIMS", className: "status-ok" };
    }

    if (verifiedClaims.some((claim) => validityState(claim) === "EXPIRED")) {
      return { label: "VERIFICATION EXPIRED", className: "status-bad" };
    }

    if (verifiedClaims.some((claim) => validityState(claim) === "NOT_YET_VALID")) {
      return { label: "NOT YET VALID", className: "status-warn" };
    }

    if (verifiedClaims.some((claim) => validityState(claim) === "NOT_TIME_BOUNDED")) {
      return { label: "FRESHNESS UNKNOWN", className: "status-warn" };
    }

    return { label: "CLAIMS RECORDED", className: "status-neutral" };
  }

  return Object.freeze({ deriveRecordState });
});
