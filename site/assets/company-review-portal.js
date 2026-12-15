(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const state = { api: "", requestId: "", token: "", claims: [], expiresAt: "" };

  function setStatus(id, message, isError = false) {
    const node = byId(id);
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("error-text", Boolean(isError));
  }

  function apiError(body, fallback) {
    const detail = body && body.error && body.error.detail;
    return typeof detail === "string" && detail ? detail : fallback;
  }

  async function post(path, payload) {
    const response = await fetch(state.api + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      cache: "no-store",
      body: JSON.stringify(payload)
    });
    let body;
    try {
      body = await response.json();
    } catch {
      throw new Error("The verification service returned an unreadable response.");
    }
    if (!response.ok || !body || !body.data) {
      throw new Error(apiError(body, "The request could not be completed."));
    }
    return body.data;
  }

  function create(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value !== undefined) element.textContent = value;
    return element;
  }

  function safeRecordLink(url) {
    try {
      const parsed = new URL(url, window.location.origin);
      const current = new URL(window.location.href);
      return parsed.protocol === "https:" &&
        parsed.hostname === current.hostname &&
        parsed.pathname.startsWith(current.pathname.replace(/company-review\.html$/, ""))
        ? parsed.href : null;
    } catch {
      return null;
    }
  }

  function renderClaim(claim, index) {
    const section = create("fieldset", "review-claim");
    const legend = create("legend", "", (index + 1) + ". " + claim.claim_id);
    section.appendChild(legend);
    section.appendChild(create("p", "review-claim-statement", claim.statement));

    if (Array.isArray(claim.source_urls) && claim.source_urls.length) {
      const sourceTitle = create("p", "review-source-title", "Evidence sources");
      section.appendChild(sourceTitle);
      const sourceList = create("ul", "review-sources");
      for (const rawUrl of claim.source_urls) {
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== "https:") continue;
          const item = create("li");
          const link = create("a", "", rawUrl);
          link.href = parsed.href;
          link.target = "_blank";
          link.rel = "noreferrer noopener";
          item.appendChild(link);
          sourceList.appendChild(item);
        } catch {
          // Ignore malformed source links; the backend also validates every link.
        }
      }
      section.appendChild(sourceList);
    }

    const choices = create("div", "review-decision-choices");
    const groupName = "decision-" + index;
    const options = [
      { value: "confirm", label: "Confirm as written" },
      { value: "correction", label: "Request a correction" },
      { value: "unable", label: "Unable to confirm" }
    ];
    for (const option of options) {
      const label = create("label", "review-radio-label");
      const radio = create("input");
      radio.type = "radio";
      radio.name = groupName;
      radio.value = option.value;
      radio.checked = option.value === "unable";
      radio.required = true;
      label.appendChild(radio);
      label.appendChild(create("span", "", option.label));
      choices.appendChild(label);
    }
    section.appendChild(choices);

    const correctionLabel = create("label", "review-correction-label", "Proposed correction (required only when requesting a correction)");
    const correction = create("textarea", "review-correction");
    correction.rows = 3;
    correction.maxLength = 1200;
    correction.name = "correction-" + index;
    correction.setAttribute("aria-label", "Proposed correction for " + claim.claim_id);
    correction.hidden = true;
    correctionLabel.appendChild(correction);
    section.appendChild(correctionLabel);

    choices.addEventListener("change", () => {
      const picked = section.querySelector('input[name="' + groupName + '"]:checked');
      correction.hidden = !picked || picked.value !== "correction";
      correction.required = Boolean(picked && picked.value === "correction");
    });

    return section;
  }

  function showError(message) {
    byId("review-loading").hidden = true;
    byId("review-app").hidden = true;
    byId("review-error").hidden = false;
    setStatus("review-error-message", message, true);
  }

  function getResponses() {
    return state.claims.map((claim, index) => {
      const selected = document.querySelector('input[name="decision-' + index + '"]:checked');
      const correction = byId("review-claims").querySelector('[name="correction-' + index + '"]');
      const decision = selected ? selected.value : "";
      return {
        claim_id: claim.claim_id,
        decision,
        correction: decision === "correction" && correction ? correction.value.trim() : ""
      };
    });
  }

  async function loadInvitation() {
    state.api = String(
      window.NOTHING_COMPANY_REVIEW_API_BASE || window.NOTHING_ENROLLMENT_API_BASE || ""
    ).trim().replace(/\/+$/, "");
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    state.requestId = fragment.get("request_id") || "";
    state.token = fragment.get("token") || "";

    // The secret stays in memory instead of remaining in the browser's visible URL/history.
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }

    if (!state.api) {
      showError("The company-review API has not been configured yet. The invitation cannot be validated on this version of the site.");
      return;
    }
    if (!/^https:\/\//i.test(state.api) || !state.requestId || !state.token) {
      showError("The invitation link is incomplete or invalid. Open the full invitation link from the email.");
      return;
    }

    try {
      const data = await post("/v1/company-review/details", {
        request_id: state.requestId,
        token: state.token
      });
      state.claims = Array.isArray(data.claims) ? data.claims : [];
      state.expiresAt = data.expires_at || "";
      if (!state.claims.length) throw new Error("This invitation contains no reviewable claims.");

      byId("review-organization").textContent = data.organization;
      byId("review-record-id").textContent = data.record_id;
      byId("review-domain").textContent = data.organization_domain;
      byId("review-expires").textContent = new Date(data.expires_at).toLocaleString();
      byId("review-scope-notice").textContent = data.scope_notice;
      const recordLink = safeRecordLink(data.record_url);
      if (recordLink) byId("review-record-link").href = recordLink;
      else byId("review-record-link").hidden = true;

      const claimsRoot = byId("review-claims");
      for (const [index, claim] of state.claims.entries()) claimsRoot.appendChild(renderClaim(claim, index));

      byId("review-loading").hidden = true;
      byId("review-error").hidden = true;
      byId("review-app").hidden = false;
    } catch (error) {
      showError(error && error.message ? error.message : "The invitation could not be validated.");
    }
  }

  byId("review-send-code").addEventListener("click", async () => {
    const button = byId("review-send-code");
    button.disabled = true;
    setStatus("review-code-status", "Requesting a one-time code…");
    try {
      const email = byId("review-email").value.trim();
      const result = await post("/v1/company-review/send-code", {
        request_id: state.requestId,
        token: state.token,
        reviewer_email: email
      });
      byId("review-code-section").hidden = false;
      setStatus("review-code-status", "Code sent if the provider accepted delivery. It expires at " + new Date(result.expires_at).toLocaleTimeString() + ". Check your inbox and spam folder.");
      byId("review-code").focus();
    } catch (error) {
      setStatus("review-code-status", error && error.message ? error.message : "The code could not be sent.", true);
    } finally {
      button.disabled = false;
    }
  });

  byId("review-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("review-submit");
    button.disabled = true;
    setStatus("review-submit-status", "Submitting the scoped review response…");
    try {
      const responses = getResponses();
      if (responses.some((item) => !item.decision)) {
        throw new Error("Select a response for every statement.");
      }
      if (responses.some((item) => item.decision === "correction" && !item.correction)) {
        throw new Error("Provide a specific correction for every statement marked for correction.");
      }
      const result = await post("/v1/company-review/respond", {
        request_id: state.requestId,
        token: state.token,
        code: byId("review-code").value.trim(),
        reviewer_name: byId("reviewer-name").value.trim(),
        reviewer_role: byId("reviewer-role").value.trim(),
        authority_declared: byId("reviewer-authority").checked,
        responses
      });
      setStatus(
        "review-submit-status",
        result.message || "Response recorded for independent review. Public verification status has not been changed."
      );
      byId("review-submit").hidden = true;
      byId("review-send-code").disabled = true;
      byId("review-form").querySelectorAll("input,textarea,button").forEach((el) => {
        el.disabled = true;
      });
    } catch (error) {
      setStatus("review-submit-status", error && error.message ? error.message : "The response could not be submitted.", true);
    } finally {
      button.disabled = false;
    }
  });

  document.addEventListener("DOMContentLoaded", loadInvitation);
})();
