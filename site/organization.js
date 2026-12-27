(() => {
  "use strict";

  const API_BASE = String(window.NOTHING_API_BASE || "").replace(/\/+$/, "");
  const ENABLED = window.NOTHING_ORGANIZATION_SELF_SERVICE_ENABLED === true;
  const byId = (id) => document.getElementById(id);
  let accessToken = null;
  let registrationId = null;
  let ownerChallengeId = null;
  let loginChallengeId = null;
  let inviteState = null;
  let inviteChallengeId = null;
  let currentProfile = null;
  let currentSession = null;
  let globalTimer = null;

  function setStatus(id, message, kind = "") {
    const element = byId(id);
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("is-error", kind === "error");
    element.classList.toggle("is-ok", kind === "ok");
  }

  function globalMessage(message) {
    const element = byId("org-global-status");
    if (!element) return;
    element.textContent = message;
    element.classList.add("visible");
    if (globalTimer) clearTimeout(globalTimer);
    globalTimer = setTimeout(() => element.classList.remove("visible"), 6000);
  }

  function clearSession() {
    accessToken = null;
    currentProfile = null;
    currentSession = null;
    byId("org-workspace").hidden = true;
    byId("org-access").hidden = false;
  }

  async function api(path, options = {}) {
    if (!API_BASE) throw new Error("The organization API is not configured on this website.");
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.auth !== false && accessToken) headers.Authorization = "Bearer " + accessToken;
    const response = await fetch(API_BASE + path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
      credentials: "omit"
    });
    const envelope = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && options.auth !== false) clearSession();
      throw new Error(envelope?.detail || envelope?.error?.detail || "The VERQIVIA service returned HTTP " + response.status + ".");
    }
    return envelope.data || envelope;
  }

  async function activateSession(result) {
    if (!result?.session?.access_token) throw new Error("The service did not return a valid sign-in session.");
    accessToken = result.session.access_token;
    byId("org-access").hidden = true;
    byId("org-workspace").hidden = false;
    await loadWorkspace();
    globalMessage("Organization workspace opened. The short-lived session is held only in this page.");
  }

  function addText(parent, tag, value, className) {
    const el = document.createElement(tag);
    el.textContent = String(value ?? "");
    if (className) el.className = className;
    parent.appendChild(el);
    return el;
  }

  async function startRegistration(event) {
    event.preventDefault();
    registrationId = null;
    ownerChallengeId = null;
    byId("org-dns-panel").hidden = true;
    byId("org-owner-code-panel").hidden = true;
    const button = byId("org-start-button");
    button.disabled = true;
    setStatus("org-registration-status", "Creating a short-lived DNS challenge…");
    try {
      const result = await api("/v1/organization/registration/start", {
        method: "POST",
        auth: false,
        body: {
          organization_name: byId("org-name").value,
          domain: byId("org-domain").value,
          owner_name: byId("org-owner-name").value,
          owner_email: byId("org-owner-email").value
        }
      });
      registrationId = result.organization_id;
      byId("org-dns-name").textContent = result.record_name;
      byId("org-dns-value").textContent = result.record_value;
      byId("org-dns-panel").hidden = false;
      setStatus("org-registration-status", "DNS challenge created for " + result.domain + ". Publish the TXT record, then verify it.", "ok");
      globalMessage("DNS challenge created. No organization identity has been confirmed yet.");
    } catch (error) {
      setStatus("org-registration-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function checkDomain() {
    if (!registrationId) return;
    const button = byId("org-check-dns");
    button.disabled = true;
    setStatus("org-registration-status", "Checking the exact DNS TXT record…");
    try {
      const result = await api("/v1/organization/registration/verify-domain", {
        method: "POST",
        auth: false,
        body: { organization_id: registrationId }
      });
      ownerChallengeId = result.challenge_id;
      byId("org-owner-code-panel").hidden = false;
      setStatus(
        "org-registration-status",
        result.status === "domain_verified_code_recently_sent"
          ? "DNS control is verified. A code was recently sent; check the same-domain mailbox."
          : "DNS control is verified. A one-time code was sent to " + result.email_hint + ".",
        "ok"
      );
    } catch (error) {
      setStatus("org-registration-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function completeRegistration() {
    if (!registrationId || !ownerChallengeId) return;
    const button = byId("org-complete-registration");
    button.disabled = true;
    setStatus("org-registration-status", "Verifying the owner mailbox and creating the workspace…");
    try {
      const result = await api("/v1/organization/registration/verify-code", {
        method: "POST",
        auth: false,
        body: {
          organization_id: registrationId,
          challenge_id: ownerChallengeId,
          code: byId("org-owner-code").value.trim(),
          owner_name: byId("org-owner-name").value
        }
      });
      await activateSession(result);
      setStatus("org-registration-status", "Organization workspace created.", "ok");
    } catch (error) {
      setStatus("org-registration-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function startLogin(event) {
    event.preventDefault();
    loginChallengeId = null;
    byId("org-login-code-panel").hidden = true;
    const button = byId("org-login-start");
    button.disabled = true;
    setStatus("org-login-status", "Requesting a one-time sign-in code…");
    try {
      const result = await api("/v1/organization/login/start", {
        method: "POST",
        auth: false,
        body: { email: byId("org-login-email").value }
      });
      loginChallengeId = result.challenge_id;
      byId("org-login-code-panel").hidden = false;
      setStatus("org-login-status", "If an active organization account exists for this address, a code has been sent. Check Inbox, Updates and Spam.");
    } catch (error) {
      setStatus("org-login-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function verifyLogin() {
    if (!loginChallengeId) return;
    const button = byId("org-login-verify");
    button.disabled = true;
    try {
      const result = await api("/v1/organization/login/verify", {
        method: "POST",
        auth: false,
        body: { challenge_id: loginChallengeId, code: byId("org-login-code").value.trim() }
      });
      await activateSession(result);
      setStatus("org-login-status", "Signed in.", "ok");
    } catch (error) {
      setStatus("org-login-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function startInviteAcceptance() {
    if (!inviteState) return;
    const button = byId("org-invite-start");
    button.disabled = true;
    setStatus("org-invite-status", "Requesting a verification code for the invited address…");
    try {
      const result = await api("/v1/organization/invitations/accept/start", {
        method: "POST",
        auth: false,
        body: { invitation_id: inviteState.invitationId, token: inviteState.token }
      });
      inviteChallengeId = result.challenge_id;
      byId("org-invite-code-panel").hidden = false;
      byId("org-invite-description").textContent =
        "Invitation for " + result.organization_name + ". Role: " + result.role + ". A code was sent to " + result.email_hint + ".";
      setStatus("org-invite-status", "Check the invited organization mailbox for the one-time code.", "ok");
    } catch (error) {
      setStatus("org-invite-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function acceptInvite() {
    if (!inviteState || !inviteChallengeId) return;
    const button = byId("org-invite-accept");
    button.disabled = true;
    try {
      const result = await api("/v1/organization/invitations/accept", {
        method: "POST",
        auth: false,
        body: {
          invitation_id: inviteState.invitationId,
          token: inviteState.token,
          challenge_id: inviteChallengeId,
          code: byId("org-invite-code").value.trim(),
          display_name: byId("org-invite-name").value
        }
      });
      inviteState = null;
      await activateSession(result);
      setStatus("org-invite-status", "Invitation accepted.", "ok");
    } catch (error) {
      setStatus("org-invite-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function loadWorkspace() {
    const session = await api("/v1/organization/session");
    currentSession = session;
    byId("org-workspace-name").textContent = session.organization.name;
    byId("org-workspace-meta").textContent =
      session.organization.domain + " · " + session.organization.identity_id;
    byId("org-workspace-role").textContent =
      session.user.display_name + " · " + session.user.role;
    byId("org-public-record-link").href =
      "./verify.html?id=" + encodeURIComponent(session.organization.identity_id);
    await loadProfile();
    try {
      await loadDisputes();
    } catch (error) {
      // A brief Pages/Worker deployment mismatch must not break existing workspace access.
      // Authentication failures still abort because api() clears accessToken on HTTP 401.
      if (!accessToken) throw error;
      const list = byId("org-disputes-list");
      list.replaceChildren();
      addText(list, "p", "Claim case tracking is temporarily unavailable. Your organization profile remains available; refresh this page later.", "note");
      setStatus("org-dispute-submit-status", error.message, "error");
    }
    const canManageTeam = ["OWNER", "ADMIN"].includes(session.user.role);
    byId("org-members-section").hidden = !canManageTeam;
    byId("org-audit-section").hidden = !canManageTeam;
    byId("org-invite-form").hidden = !canManageTeam;
    if (canManageTeam) {
      await Promise.all([loadUsers(), loadAudit()]);
    }
  }

  async function loadProfile() {
    const result = await api("/v1/organization/profile");
    currentProfile = result;
    const identity = result.identity;
    byId("org-profile-name").value = identity.subject?.name || "";
    byId("org-profile-website").value = identity.subject?.website || "";
    byId("org-profile-description").value = identity.subject?.description || "";
    const claims = (identity.claims || []).filter((claim) => claim.status === "SELF-CLAIMED");
    byId("org-profile-claims").value = claims.map((claim) => claim.statement).join("\n");
    byId("org-profile-name").disabled = !["OWNER", "ADMIN"].includes(currentSession.user.role);
    byId("org-profile-website").disabled = !["OWNER", "ADMIN"].includes(currentSession.user.role);
    byId("org-profile-description").disabled = !["OWNER", "ADMIN"].includes(currentSession.user.role);
    byId("org-profile-claims").disabled = !["OWNER", "ADMIN", "EDITOR"].includes(currentSession.user.role);
    byId("org-save-profile").disabled = !["OWNER", "ADMIN", "EDITOR"].includes(currentSession.user.role);
    setStatus("org-profile-status", "Loaded revision " + result.revision + ". The domain-control claim is protected and cannot be edited here.", "ok");
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!currentProfile) return;
    const existing = (currentProfile.identity.claims || []).filter((claim) => claim.status === "SELF-CLAIMED");
    const statements = byId("org-profile-claims").value
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (statements.length > 20) {
      setStatus("org-profile-status", "Enter no more than 20 self-claimed statements.", "error");
      return;
    }
    const claims = statements.map((statement, index) => ({
      ...(existing[index] ? { claim_id: existing[index].claim_id } : {}),
      statement
    }));
    const button = byId("org-save-profile");
    button.disabled = true;
    setStatus("org-profile-status", "Saving with revision control…");
    try {
      const result = await api("/v1/organization/profile", {
        method: "POST",
        body: {
          expected_revision: currentProfile.revision,
          subject: {
            name: byId("org-profile-name").value,
            website: byId("org-profile-website").value,
            description: byId("org-profile-description").value
          },
          claims
        }
      });
      setStatus("org-profile-status", "Saved revision " + result.revision + ". New statements remain SELF-CLAIMED.", "ok");
      await loadProfile();
      globalMessage("Organization identity changes saved with an audit event.");
    } catch (error) {
      setStatus("org-profile-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }


  async function loadDisputeTarget(event) {
    event.preventDefault();
    const id = byId("org-dispute-target-id").value.trim().toUpperCase();
    if (!/^NTH-\d{6}$/.test(id)) {
      setStatus("org-dispute-submit-status", "Enter a valid NTH-XXXXXX identity ID.", "error");
      return;
    }
    const button = byId("org-dispute-load");
    button.disabled = true;
    setStatus("org-dispute-submit-status", "Loading public claims…");
    try {
      const result = await api("/v1/identity/" + encodeURIComponent(id), { auth: false });
      const claims = Array.isArray(result.claims) ? result.claims : [];
      if (!claims.length) throw new Error("This public identity has no claims available to challenge.");
      const select = byId("org-dispute-claim");
      select.replaceChildren();
      for (const claim of claims) {
        const option = document.createElement("option");
        option.value = claim.claim_id;
        option.textContent = claim.claim_id + " — " + claim.statement + " [" + claim.status + "]";
        select.appendChild(option);
      }
      byId("org-dispute-target-summary").textContent =
        (result.subject?.name || id) + " · " + id + " · " + claims.length + " public claim(s).";
      byId("org-dispute-target-panel").hidden = false;
      const canSubmit = ["OWNER", "ADMIN", "EDITOR"].includes(currentSession?.user?.role);
      byId("org-dispute-form").hidden = !canSubmit;
      setStatus("org-dispute-submit-status", canSubmit
        ? "Choose the precise claim and explain the issue with public evidence."
        : "Your role is read-only. Ask an organization owner, administrator or editor to submit a dispute.");
    } catch (error) {
      byId("org-dispute-target-panel").hidden = true;
      setStatus("org-dispute-submit-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function submitClaimDispute(event) {
    event.preventDefault();
    const button = byId("org-dispute-submit");
    button.disabled = true;
    setStatus("org-dispute-submit-status", "Submitting the claim dispute with an audit event…");
    const evidence = byId("org-dispute-evidence").value
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    try {
      const result = await api("/v1/organization/claim-disputes", {
        method: "POST",
        body: {
          nothing_id: byId("org-dispute-target-id").value.trim().toUpperCase(),
          claim_id: byId("org-dispute-claim").value,
          category: byId("org-dispute-category").value,
          description: byId("org-dispute-description").value,
          proposed_correction: byId("org-dispute-correction").value,
          evidence_urls: evidence
        }
      });
      setStatus("org-dispute-submit-status",
        "Case " + result.dispute_id + " created. Its status is OPEN; the public claim has not been changed.", "ok");
      byId("org-dispute-description").value = "";
      byId("org-dispute-correction").value = "";
      byId("org-dispute-evidence").value = "";
      await loadDisputes();
      globalMessage("Claim dispute submitted and added to your organization's case history.");
    } catch (error) {
      setStatus("org-dispute-submit-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  function addEvidenceLinks(parent, urls) {
    if (!Array.isArray(urls) || !urls.length) return;
    const container = document.createElement("div");
    container.className = "org-dispute-evidence";
    addText(container, "strong", "Evidence");
    for (const value of urls) {
      let url;
      try { url = new URL(value); } catch { continue; }
      if (url.protocol !== "https:") continue;
      const link = document.createElement("a");
      link.href = url.toString();
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = url.hostname + url.pathname;
      container.appendChild(link);
    }
    parent.appendChild(container);
  }

  function disputeRow(dispute) {
    const row = document.createElement("article");
    row.className = "org-dispute-case";
    addText(row, "strong", dispute.dispute_id + " · " + dispute.status, "org-dispute-case-title");
    addText(row, "small",
      dispute.nothing_id + " / " + dispute.claim_id + " · " + dispute.category + " · " + dispute.submitted_at);
    addText(row, "p", dispute.claim_statement_snapshot, "org-dispute-claim-snapshot");
    addText(row, "p", dispute.description);
    if (dispute.proposed_correction) addText(row, "p", "Suggested correction: " + dispute.proposed_correction);
    addEvidenceLinks(row, dispute.evidence_urls);
    const history = document.createElement("details");
    history.className = "org-dispute-history";
    const historySummary = document.createElement("summary");
    historySummary.textContent = "View full case event history";
    const historyContent = document.createElement("div");
    historyContent.className = "org-dispute-history-content";
    history.append(historySummary, historyContent);
    let historyLoaded = false;
    let historyLoading = false;
    history.addEventListener("toggle", async () => {
      if (!history.open || historyLoaded || historyLoading) return;
      historyLoading = true;
      historyContent.replaceChildren();
      addText(historyContent, "p", "Loading case events…", "note");
      try {
        const result = await api("/v1/organization/claim-disputes/" + encodeURIComponent(dispute.dispute_id));
        historyContent.replaceChildren();
        for (const event of result.events || []) {
          const item = document.createElement("div");
          item.className = "org-dispute-event";
          addText(item, "strong", event.event_type);
          addText(item, "small", event.occurred_at + " · " + event.actor_type);
          const payload = event.payload || {};
          const message = payload.message || payload.review_note || payload.description;
          if (message) addText(item, "p", message);
          if (payload.proposed_correction) addText(item, "p", "Suggested correction: " + payload.proposed_correction);
          const urls = Array.isArray(payload.evidence_urls)
            ? payload.evidence_urls
            : (payload.evidence_url ? [payload.evidence_url] : []);
          addEvidenceLinks(item, urls);
          historyContent.appendChild(item);
        }
        if (!result.events?.length) addText(historyContent, "p", "No case events are available.", "note");
        historyLoaded = true;
      } catch (error) {
        historyContent.replaceChildren();
        addText(historyContent, "p", error.message, "org-status is-error");
      } finally {
        historyLoading = false;
      }
    });
    row.appendChild(history);
    if (["OPEN", "UNDER_REVIEW", "NEEDS_INFORMATION"].includes(dispute.status) &&
        ["OWNER", "ADMIN", "EDITOR"].includes(currentSession?.user?.role)) {
      const details = document.createElement("details");
      details.className = "org-dispute-supplement";
      addText(details, "summary", "Add information to this case");
      const form = document.createElement("form");
      const messageLabel = document.createElement("label");
      messageLabel.textContent = "Additional information (at least 20 characters)";
      const message = document.createElement("textarea");
      message.rows = 3;
      message.maxLength = 3000;
      message.required = true;
      message.minLength = 20;
      const evidenceLabel = document.createElement("label");
      evidenceLabel.textContent = "Additional public HTTPS URLs (one per line)";
      const evidence = document.createElement("textarea");
      evidence.rows = 2;
      evidence.maxLength = 10000;
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.textContent = "Submit additional information";
      form.append(messageLabel, message, evidenceLabel, evidence, submit);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const links = evidence.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
          await api("/v1/organization/claim-disputes/" + encodeURIComponent(dispute.dispute_id) + "/supplement", {
            method: "POST",
            body: { message: message.value, evidence_urls: links }
          });
          globalMessage("Additional information was appended to the case history.");
          await loadDisputes();
        } catch (error) {
          globalMessage(error.message);
        } finally {
          submit.disabled = false;
        }
      });
      details.appendChild(form);
      row.appendChild(details);
    }
    return row;
  }

  async function loadDisputes() {
    const result = await api("/v1/organization/claim-disputes");
    const list = byId("org-disputes-list");
    if (!list) return;
    list.replaceChildren();
    for (const dispute of result.disputes || []) list.appendChild(disputeRow(dispute));
    if (!result.disputes?.length) addText(list, "p", "No claim disputes have been submitted by this organization yet.", "note");
  }

  function userRow(user) {
    const row = document.createElement("div");
    row.className = "org-member";
    const main = document.createElement("div");
    main.className = "org-member-main";
    addText(main, "strong", user.display_name || user.email);
    addText(main, "small", user.email + " · " + user.role + " · " + user.status);
    row.appendChild(main);
    if (user.role !== "OWNER" && user.status === "ACTIVE") {
      const controls = document.createElement("div");
      controls.className = "org-member-controls";
      const select = document.createElement("select");
      for (const role of ["ADMIN", "EDITOR", "REVIEWER"]) {
        const option = document.createElement("option");
        option.value = role;
        option.textContent = role;
        option.selected = user.role === role;
        if (currentSession.user.role === "ADMIN" && role === "ADMIN") option.disabled = true;
        select.appendChild(option);
      }
      const change = document.createElement("button");
      change.type = "button";
      change.className = "button secondary";
      change.textContent = "Change role";
      change.addEventListener("click", async () => {
        change.disabled = true;
        try {
          await api("/v1/organization/users/role", {
            method: "POST",
            body: { user_id: user.user_id, role: select.value }
          });
          globalMessage("Member role updated.");
          await loadUsers();
        } catch (error) {
          globalMessage(error.message);
        } finally {
          change.disabled = false;
        }
      });
      const revoke = document.createElement("button");
      revoke.type = "button";
      revoke.className = "button secondary";
      revoke.textContent = "Revoke access";
      revoke.addEventListener("click", async () => {
        if (!window.confirm("Revoke this member's organization access?")) return;
        revoke.disabled = true;
        try {
          await api("/v1/organization/users/revoke", {
            method: "POST",
            body: { user_id: user.user_id }
          });
          globalMessage("Member access revoked.");
          await loadUsers();
        } catch (error) {
          globalMessage(error.message);
        } finally {
          revoke.disabled = false;
        }
      });
      controls.append(select, change, revoke);
      row.appendChild(controls);
    }
    return row;
  }

  async function loadUsers() {
    const result = await api("/v1/organization/users");
    const list = byId("org-members-list");
    list.replaceChildren();
    for (const user of result.users || []) list.appendChild(userRow(user));
    if (!result.users?.length) addText(list, "p", "No active organization members.", "note");
  }

  async function loadAudit() {
    const result = await api("/v1/organization/audit");
    const list = byId("org-audit-list");
    list.replaceChildren();
    for (const event of result.events || []) {
      const row = document.createElement("div");
      row.className = "org-audit-item";
      addText(row, "strong", event.action);
      addText(row, "small", event.occurred_at + " · actor " + (event.actor_user_id || "system"));
      if (event.target_id) addText(row, "p", "Target: " + event.target_id);
      list.appendChild(row);
    }
    if (!result.events?.length) addText(list, "p", "No organization activity recorded yet.", "note");
  }

  async function createInvitation(event) {
    event.preventDefault();
    const button = byId("org-send-invitation");
    button.disabled = true;
    setStatus("org-invite-create-status", "Sending a private invitation…");
    try {
      const result = await api("/v1/organization/invitations", {
        method: "POST",
        body: {
          email: byId("org-member-email").value,
          role: byId("org-member-role").value
        }
      });
      setStatus("org-invite-create-status", "Invitation sent to " + result.email_hint + ". It expires on " + result.expires_at + ".", "ok");
      byId("org-member-email").value = "";
      globalMessage("Team invitation sent. Access is activated only after the invitee verifies their mailbox.");
    } catch (error) {
      setStatus("org-invite-create-status", error.message, "error");
    } finally {
      button.disabled = false;
    }
  }

  async function logout() {
    try {
      if (accessToken) await api("/v1/organization/session/logout", { method: "POST", body: {} });
    } catch {}
    clearSession();
    globalMessage("Signed out. The session token has been discarded from this page.");
  }

  function readInviteFromFragment() {
    const raw = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(raw);
    const invitationId = params.get("invite");
    const token = params.get("token");
    if (!invitationId || !token) return;
    inviteState = { invitationId, token };
    history.replaceState(null, "", window.location.pathname + window.location.search);
    byId("org-invite-panel").hidden = false;
    byId("org-invite-description").textContent = "A private organization invitation is ready. Request a one-time code to the invited organization mailbox.";
  }

  function wire() {
    if (!API_BASE || !ENABLED) {
      for (const id of ["org-start-button","org-check-dns","org-complete-registration","org-login-start","org-login-verify","org-invite-start","org-invite-accept"]) {
        const control = byId(id);
        if (control) control.disabled = true;
      }
      setStatus("org-registration-status", "Organization self-service is not enabled on this deployment.");
      setStatus("org-login-status", "Organization sign-in is not enabled on this deployment.");
    }
    byId("org-registration-form").addEventListener("submit", startRegistration);
    byId("org-check-dns").addEventListener("click", checkDomain);
    byId("org-complete-registration").addEventListener("click", completeRegistration);
    byId("org-copy-dns").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(byId("org-dns-value").textContent);
        globalMessage("DNS TXT value copied.");
      } catch {
        globalMessage("Clipboard access is unavailable. Select and copy the TXT value manually.");
      }
    });
    byId("org-login-form").addEventListener("submit", startLogin);
    byId("org-login-verify").addEventListener("click", verifyLogin);
    byId("org-invite-start").addEventListener("click", startInviteAcceptance);
    byId("org-invite-accept").addEventListener("click", acceptInvite);
    byId("org-dispute-lookup").addEventListener("submit", loadDisputeTarget);
    byId("org-dispute-form").addEventListener("submit", submitClaimDispute);
    byId("org-profile-form").addEventListener("submit", saveProfile);
    byId("org-invite-form").addEventListener("submit", createInvitation);
    byId("org-logout").addEventListener("click", logout);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { wire(); readInviteFromFragment(); });
  } else {
    wire();
    readInviteFromFragment();
  }
})();
