(() => {
  "use strict";

  const API_BASE = String(
    window.NOTHING_ENROLLMENT_API_BASE || window.NOTHING_API_BASE || ""
  ).replace(/\/$/, "");
  const ENABLED = window.NOTHING_IDENTITY_CONTROL_ENABLED === true;
  const $ = (id) => document.getElementById(id);

  const checkbox = $("official-confirmation-toggle");
  const panel = $("company-confirmation-panel");
  const status = $("company-confirmation-status");
  const codeBox = $("company-confirmation-code");
  const domainBox = $("company-confirmation-domain");
  const recordNameBox = $("company-confirmation-record-name");
  const recordValueBox = $("company-confirmation-record-value");
  const verifyButton = $("verify-domain-control");
  const resultBox = $("company-confirmation-result");
  const lookup = $("nothing-id");

  if (!checkbox || !panel || !status || !verifyButton || !lookup) return;

  let currentChallenge = null;
  let requestGeneration = 0;

  function message(text) {
    status.textContent = text;
    status.hidden = false;
  }

  function requestedDomain() {
    const value = String(lookup.value || "").trim();
    const normalized = value.toUpperCase();

    if (normalized === "SPACEX" || normalized === "NTH-000002" ||
        normalized === "SPACE EXPLORATION TECHNOLOGIES CORP" ||
        normalized === "SPACE EXPLORATION TECHNOLOGIES") {
      return "spacex.com";
    }

    if (/^NTH-[0-9]{6}$/i.test(value)) {
      throw new Error(
        "This record does not provide an organization-domain challenge. Choose SpaceX or enter an organization domain."
      );
    }

    const domain = value.toLowerCase().replace(/\.$/, "");
    if (domain.length > 253 ||
        !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
      throw new Error(
        "For this workflow, enter SpaceX or the exact official domain (for example, example.com), not a company display name."
      );
    }
    return domain;
  }

  async function apiJson(path, options = {}) {
    if (!API_BASE) {
      throw new Error("The official verification API is not configured on this public deployment. No code has been issued.");
    }
    const response = await fetch(API_BASE + path, {
      ...options,
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      cache: "no-store"
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(
        body?.error?.detail || body?.detail ||
        ("The official verification service returned HTTP " + response.status + ".")
      );
    }
    return body.data || body;
  }

  function resetResult() {
    resultBox.hidden = true;
    resultBox.textContent = "";
  }

  async function startChallenge() {
    const generation = ++requestGeneration;
    currentChallenge = null;
    codeBox.hidden = true;
    verifyButton.disabled = true;
    resetResult();
    panel.hidden = false;

    if (!ENABLED || !API_BASE) {
      message(
        "The advanced DNS domain-control check is not enabled on this deployment. No confirmation code has been issued, and no challenge has been issued. Use the no-DNS claim-review panel on the public record page to prepare a manual response; that response is not an automatic company confirmation."
      );
      return;
    }

    let domain;
    try {
      domain = requestedDomain();
    } catch (error) {
      message(error.message);
      return;
    }

    message("Requesting a short-lived, server-signed DNS TXT challenge for " + domain + "…");

    try {
      const challenge = await apiJson(
        "/v1/organization/domain-challenge?domain=" + encodeURIComponent(domain)
      );
      if (generation !== requestGeneration) return;
      if (!challenge || typeof challenge.challenge !== "string" ||
          typeof challenge.record_name !== "string" ||
          typeof challenge.record_value !== "string") {
        throw new Error("The server response did not contain the expected challenge fields. No confirmation was recorded.");
      }

      currentChallenge = { domain, challenge: challenge.challenge };
      domainBox.textContent = domain;
      recordNameBox.textContent = challenge.record_name;
      recordValueBox.textContent = challenge.record_value;
      codeBox.hidden = false;
      verifyButton.disabled = false;
      message(
        "Challenge issued. The authorized organization representative must publish this exact TXT record in the organization's DNS control panel. The company is not yet verified."
      );
    } catch (error) {
      if (generation !== requestGeneration) return;
      message(error.message || "The challenge could not be issued. No confirmation was recorded.");
    }
  }

  async function verifyPublishedChallenge() {
    resetResult();
    if (!currentChallenge) {
      message("Request a fresh challenge before checking DNS.");
      return;
    }

    verifyButton.disabled = true;
    message("Checking the published DNS TXT record…");
    try {
      const checked = await apiJson("/v1/organization/domain-verify", {
        method: "POST",
        body: JSON.stringify({
          domain: currentChallenge.domain,
          challenge: currentChallenge.challenge
        })
      });
      if (checked.domain_controlled !== true) {
        resultBox.hidden = false;
        resultBox.textContent =
          "DNS control was not verified. Check the TXT record name and value, allow for DNS propagation, and retry before the challenge expires.";
        message("Domain control not verified.");
        return;
      }

      resultBox.hidden = false;
      resultBox.textContent =
        "DNS domain control verified for " + currentChallenge.domain +
        ". This only proves control of the challenged domain at the check time. It does not by itself certify the legal entity, authorize every representative, or mean SpaceX has endorsed or signed the VERQIVIA record.";
      message("Domain-control challenge passed; company identity/endorsement is still a separate decision.");
    } catch (error) {
      resultBox.hidden = false;
      resultBox.textContent = error.message || "DNS verification could not be completed.";
      message("Domain-control check did not complete.");
    } finally {
      verifyButton.disabled = false;
    }
  }

  checkbox.addEventListener("change", () => {
    if (!checkbox.checked) {
      requestGeneration += 1;
      currentChallenge = null;
      panel.hidden = true;
      codeBox.hidden = true;
      verifyButton.disabled = true;
      resetResult();
      status.textContent = "";
      return;
    }
    startChallenge();
  });

  verifyButton.addEventListener("click", verifyPublishedChallenge);

  lookup.addEventListener("input", () => {
    if (checkbox.checked) {
      requestGeneration += 1;
      currentChallenge = null;
      codeBox.hidden = true;
      verifyButton.disabled = true;
      resetResult();
      message("The lookup value changed. Uncheck and re-check the option to request a challenge for the selected organization/domain.");
    }
  });
})();
