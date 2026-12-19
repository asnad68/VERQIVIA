(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const api = String(
    window.NOTHING_COMPANY_REVIEW_API_BASE || window.NOTHING_ENROLLMENT_API_BASE || ""
  ).trim().replace(/\/+$/, "");
  const labels = {
    NOT_REQUESTED: ["NOT REQUESTED", "No company-confirmation request has been sent.", "status-neutral"],
    REQUEST_QUEUED: ["REQUEST QUEUED", "The invitation is queued. This does not mean the organization has reviewed the record.", "status-warn"],
    REQUEST_SENT: ["REQUEST SENT", "The email provider accepted the invitation request. This does not mean the organization has reviewed or confirmed any claim.", "status-warn"],
    DELIVERY_FAILED: ["DELIVERY FAILED", "The email provider did not accept the invitation. No confirmation is recorded.", "status-bad"],
    RESPONSE_RECEIVED_UNVERIFIED: ["RESPONSE RECEIVED — UNVERIFIED", "A response was received but has not passed independent review. No claims are company-confirmed.", "status-warn"],
    COMPANY_CONFIRMED: ["COMPANY-CONFIRMED", "The organization-specific review was independently checked. Only the claims listed below are confirmed.", "status-ok"],
    DECLINED: ["DECLINED", "The organization declined to confirm the reviewed claims.", "status-neutral"],
    EXPIRED: ["CONFIRMATION EXPIRED", "The prior scoped confirmation has expired and is no longer active.", "status-warn"],
    REVOKED: ["CONFIRMATION REVOKED", "The prior scoped confirmation has been revoked and is no longer active.", "status-bad"],
    AWAITING_COMPANY_CONFIRMATION: ["AWAITING COMPANY CONFIRMATION", "No active company confirmation is recorded.", "status-neutral"],
    API_NOT_CONFIGURED: ["LIVE STATUS NOT CONNECTED", "The public page is not connected to a live company-review API. This record is a static demo; no live company confirmation can be checked here.", "status-warn"],
    STATUS_UNAVAILABLE: ["LIVE STATUS UNAVAILABLE", "The live company-review service could not be reached. Do not treat this page as proof of company confirmation.", "status-warn"]
  };

  function setText(id, value) {
    const node = byId(id);
    if (node) node.textContent = value == null ? "" : String(value);
  }

  function renderStatus(data) {
    const panel = byId("live-company-review-status");
    const badge = byId("live-company-review-badge");
    if (!panel || !badge) return;
    const state = labels[data && data.status] || ["STATUS UNAVAILABLE", "The backend returned an unknown status. Do not treat this as company confirmation.", "status-neutral"];
    panel.hidden = false;
    badge.textContent = state[0];
    badge.className = "status " + state[2];
    setText("live-company-review-message", data && data.message ? data.message : state[1]);

    const claimsRoot = byId("live-company-review-claims");
    claimsRoot.replaceChildren();
    if (Array.isArray(data && data.confirmed_claims)) {
      for (const claim of data.confirmed_claims) {
        const item = document.createElement("li");
        const strong = document.createElement("strong");
        strong.textContent = (claim.claim_id || "Claim") + ": ";
        item.appendChild(strong);
        item.appendChild(document.createTextNode(claim.statement || ""));
        claimsRoot.appendChild(item);
      }
    }

    const evidence = byId("live-company-review-evidence");
    evidence.replaceChildren();
    if (data && typeof data.authority_evidence_url === "string") {
      try {
        const url = new URL(data.authority_evidence_url);
        if (url.protocol === "https:") {
          const label = document.createElement("span");
          label.textContent = "Evidence reviewed: ";
          const link = document.createElement("a");
          link.href = url.href;
          link.textContent = url.href;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
          evidence.append(label, link);
        }
      } catch {
        // Invalid links are omitted from public output.
      }
    }
    if (data && data.expires_at) {
      if (evidence.childNodes.length) evidence.appendChild(document.createTextNode(" · "));
      evidence.appendChild(document.createTextNode("Review expiry: " + new Date(data.expires_at).toLocaleDateString()));
    }
  }

  async function loadStatus(recordId) {
    if (!api || !/^https:\/\//i.test(api)) {
      renderStatus({
        status: "API_NOT_CONFIGURED",
        message: "The public page is not connected to a live company-review API. This record is a static demo; no live company confirmation can be checked here."
      });
      return;
    }
    const panel = byId("live-company-review-status");
    if (panel) panel.hidden = false;
    setText("live-company-review-message", "Checking the live company-review status…");
    const badge = byId("live-company-review-badge");
    if (badge) {
      badge.textContent = "CHECKING";
      badge.className = "status status-neutral";
    }
    try {
      const response = await fetch(api + "/v1/company-review/status?record_id=" + encodeURIComponent(recordId), {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        headers: { "Accept": "application/json" }
      });
      const body = await response.json();
      if (!response.ok || !body || !body.data) {
        throw new Error("The live status endpoint did not return a valid response.");
      }
      renderStatus(body.data);
    } catch {
      renderStatus({
        status: "STATUS_UNAVAILABLE",
        message: "The live company-review status could not be retrieved. Do not treat this page as proof of company confirmation."
      });
    }
  }

  function observeRecord() {
    if (!api || !/^https:\/\//i.test(api)) {
      renderStatus({
        status: "API_NOT_CONFIGURED",
        message: "The public page is not connected to a live company-review API. This record is a static demo; no live company confirmation can be checked here."
      });
      return;
    }
    const target = byId("identity-id");
    if (!target) return;
    let lastId = "";
    const refresh = () => {
      const id = (target.textContent || "").trim();
      if (!/^[A-Za-z0-9._:-]{1,64}$/.test(id) || id === "—" || id === lastId) return;
      lastId = id;
      loadStatus(id);
    };
    const observer = new MutationObserver(refresh);
    observer.observe(target, { childList: true, subtree: true, characterData: true });
    refresh();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", observeRecord, { once: true });
  } else {
    observeRecord();
  }
})();
