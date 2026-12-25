(() => {
  "use strict";

  const API_BASE = String(window.NOTHING_API_BASE || "").replace(/\/+$/, "");
  const byId = (id) => document.getElementById(id);
  const refreshButton = byId("status-refresh");
  const overall = byId("status-overall");
  const overallText = byId("status-overall-text");
  const lastChecked = byId("status-last-checked");

  function setCheck(name, state, detail) {
    const card = document.querySelector('[data-check="' + name + '"]');
    const label = byId(name + "-state");
    const message = byId(name + "-detail");
    if (!card || !label || !message) return;
    card.dataset.state = state;
    label.textContent = state === "ok" ? "READY" : state === "bad" ? "NOT CONFIRMED" : "CHECKING";
    message.textContent = detail;
  }

  function fetchJson(path) {
    if (!API_BASE) return Promise.reject(new Error("API endpoint is not configured."));
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 9000);
    return fetch(API_BASE + path, {
      method: "GET",
      headers: {Accept: "application/json"},
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal
    }).then(async (response) => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).finally(() => window.clearTimeout(timeout));
  }

  async function checkReadiness() {
    const payload = await fetchJson("/readyz");
    const ready = payload && payload.status === "ready" &&
      payload.database === true &&
      payload.identity_api === true &&
      payload.organization_api === true;
    if (!ready) throw new Error("The readiness response did not confirm every required component.");
    return "Worker and required D1 tables responded successfully.";
  }

  async function checkDemoProfile() {
    const payload = await fetchJson("/v1/identity/NTH-000001/profile");
    const profile = payload && payload.data;
    if (!profile || profile.verqivia_id !== "NTH-000001" ||
        profile.profile_type !== "VERQIVIA-PORTABLE-VERIFICATION-PROFILE") {
      throw new Error("The returned profile did not match the synthetic demo record.");
    }
    return "The public profile endpoint returned the expected synthetic demo identity (NTH-000001).";
  }

  async function runChecks() {
    refreshButton.disabled = true;
    overall.dataset.state = "checking";
    overallText.textContent = "Checking VERQIVIA services…";
    setCheck("api", "checking", "Checking the Worker readiness endpoint…");
    setCheck("profile", "checking", "Checking the synthetic demo profile route…");

    const checks = await Promise.allSettled([checkReadiness(), checkDemoProfile()]);
    const apiOk = checks[0].status === "fulfilled";
    const profileOk = checks[1].status === "fulfilled";
    setCheck("api", apiOk ? "ok" : "bad", apiOk ? checks[0].value :
      "Could not confirm API and database readiness from this browser. Check connection, CORS and service availability.");
    setCheck("profile", profileOk ? "ok" : "bad", profileOk ? checks[1].value :
      "Could not confirm the public demo profile route from this browser.");

    const allOk = apiOk && profileOk;
    overall.dataset.state = allOk ? "ok" : "bad";
    overallText.textContent = allOk ? "All configured live checks passed at this time." :
      "One or more live checks could not be confirmed.";
    lastChecked.textContent = "Last checked: " + new Intl.DateTimeFormat("en", {
      dateStyle: "medium", timeStyle: "medium", timeZoneName: "short"
    }).format(new Date());
    refreshButton.disabled = false;
  }

  refreshButton.addEventListener("click", () => {
    runChecks().catch(() => {
      overall.dataset.state = "bad";
      overallText.textContent = "Status checks could not be completed.";
      lastChecked.textContent = "Last checked: " + new Date().toISOString();
      refreshButton.disabled = false;
    });
  });
  runChecks().catch(() => {
    overall.dataset.state = "bad";
    overallText.textContent = "Status checks could not be completed.";
    lastChecked.textContent = "Last checked: " + new Date().toISOString();
    refreshButton.disabled = false;
  });
})();
