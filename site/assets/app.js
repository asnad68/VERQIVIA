(() => {
  "use strict";

  const DEMO_DATA_URL = "./data/demo-bundle.json";
  const DEMO_PROOF_URL = "./data/demo-proof.json";
  const DEMO_ISSUER_REGISTRY_URLS = ["./data/demo-issuer-registry.json?v=2", "./data/demo-issuer-registry.json"];
  const API_BASE = String(window.NOTHING_API_BASE || "").replace(/\/$/, "");
  const ID_PATTERN = /^NTH-[0-9]{6}$/;
  const PUBLIC_SOURCE_ALIASES = Object.freeze({
    "SPACEX": "NTH-000002",
    "SPACE EXPLORATION TECHNOLOGIES CORP": "NTH-000002",
    "SPACE EXPLORATION TECHNOLOGIES": "NTH-000002"
  });

  function resolveRequestedRecord(value) {
    const input = String(value ?? "").trim();
    const normalized = input.toUpperCase();
    if (PUBLIC_SOURCE_ALIASES[normalized]) {
      return { id: PUBLIC_SOURCE_ALIASES[normalized], input: "SpaceX" };
    }
    if (ID_PATTERN.test(normalized)) {
      return { id: normalized, input: normalized };
    }
    return { id: null, input };
  }

  const $ = (selector) => document.querySelector(selector);

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function statusClass(status) {
    if (status === "VERIFIED" || status === "SOURCE-VERIFIED") return "status-ok";
    if (
      status === "SELF-CLAIMED" ||
      status === "INCONCLUSIVE" ||
      status === "NOT_YET_VALID" ||
      status === "NOT_TIME_BOUNDED"
    ) return "status-warn";
    if (
      status === "EXPIRED" ||
      status === "REVOKED" ||
      status === "NOT-VERIFIED"
    ) return "status-bad";
    return "status-neutral";
  }

  function currentEvent(events, claimId) {
    const claimEvents = events
      .filter((event) => event.claim_id === claimId)
      .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));

    const superseded = new Set(
      claimEvents
        .filter((event) => event.supersedes)
        .map((event) => event.supersedes)
    );

    return claimEvents.find((event) => !superseded.has(event.id || event.event_id)) || null;
  }

  function normalizeDemo(bundle, nothingId) {
    const identity = bundle.identities.find(
      (item) => item.nothing_id === nothingId
    );
    if (!identity) return null;

    const events = bundle.verification_events.filter(
      (event) => event.subject === identity.nothing_id
    );
    const evidence = bundle.evidence.filter((item) =>
      events.some((event) => (event.evidence || []).includes(item.evidence_id))
    );

    return {
      mode: "demo",
      nothingId,
      identity,
      events,
      evidence,
      procedures: bundle.procedure_registry?.procedures || [],
      recordMetadata: bundle.record_metadata?.[nothingId] || { classification: "signed_synthetic_demo" },
      metadata: {
        api_version: "demo",
        protocol_version: bundle.bundle_version || "0.1"
      }
    };
  }

  async function fetchJson(path) {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: "application/json" },
      cache: "no-store"
    });
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const body = await response.json();
        detail = body.detail || detail;
      } catch {}
      const error = new Error(detail);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function loadLive(nothingId) {
    const [identityPayload, eventsPayload] = await Promise.all([
      fetchJson(`/v1/identity/${encodeURIComponent(nothingId)}`),
      fetchJson(`/v1/identity/${encodeURIComponent(nothingId)}/verification-events`)
    ]);

    const events = eventsPayload.data.events || [];
    const evidenceIds = [
      ...new Set(events.flatMap((event) => event.evidence || []))
    ];
    const procedureKeys = [
      ...new Set(
        events
          .filter((event) => event.procedure?.id && event.procedure?.version)
          .map((event) => `${event.procedure.id}@@${event.procedure.version}`)
      )
    ];

    const [evidencePayloads, procedurePayloads] = await Promise.all([
      Promise.all(
        evidenceIds.map((id) =>
          fetchJson(`/v1/evidence/${encodeURIComponent(id)}`).catch(() => null)
        )
      ),
      Promise.all(
        procedureKeys.map((key) => {
          const [procedureId, version] = key.split("@@");
          return fetchJson(
            `/v1/procedures/${encodeURIComponent(procedureId)}/${encodeURIComponent(version)}`
          ).catch(() => null);
        })
      )
    ]);

    const proofReference =
      (identityPayload.data.cryptographic_proofs || [])[0] || null;
    const proofEnvelopeId =
      proofReference?.envelope_id ||
      proofReference?.envelope?.envelope_id ||
      null;
    const proofPayload = proofEnvelopeId
      ? await fetchJson(
          `/v1/proofs/${encodeURIComponent(proofEnvelopeId)}`
        ).catch(() => null)
      : null;
    const proofView = proofPayload?.data || proofReference;

    return {
      mode: "live",
      nothingId,
      identity: identityPayload.data,
      recordMetadata: identityPayload.data.recordMetadata || {},
      events,
      evidence: evidencePayloads
        .map((payload) => payload?.data)
        .filter(Boolean),
      procedures: procedurePayloads
        .map((payload) => payload?.data)
        .filter(Boolean),
      proof: proofView?.envelope || null,
      proofVerification: proofView?.verification || null,
      metadata: identityPayload.meta || {},
      liveError: null
    };
  }

  async function fetchFirstJson(urls) {
    const failures = [];
    for (const url of urls) {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok) return await response.json();
        failures.push(url + ": HTTP " + response.status);
      } catch (error) {
        failures.push(url + ": " + (error.message || "request failed"));
      }
    }
    const error = new Error(
      "Unable to load demo issuer registry. " + failures.join(" | ")
    );
    error.code = "REGISTRY_UNAVAILABLE";
    throw error;
  }

  async function loadDemo(nothingId) {
    const response = await fetch(DEMO_DATA_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error("Unable to load demo dataset (HTTP " + response.status + ").");
    }
    const bundle = await response.json();
    const record = normalizeDemo(bundle, nothingId);
    if (!record) return null;

    const diagnostics = { proofLoaded: false, registryLoaded: false, warnings: [] };

    // A public-source record must never inherit the cryptographic proof for the
    // unrelated synthetic NTH-000001 fixture.
    if (record.recordMetadata?.classification === "public_source_research") {
      record.proof = null;
      record.issuerRegistry = null;
      record.diagnostics = diagnostics;
      return record;
    }

    try {
      const proofResponse = await fetch(DEMO_PROOF_URL, { cache: "no-store" });
      if (!proofResponse.ok) {
        throw new Error("Unable to load demo proof (HTTP " + proofResponse.status + ").");
      }
      record.proof = await proofResponse.json();
      diagnostics.proofLoaded = true;
    } catch (error) {
      record.proof = null;
      diagnostics.warnings.push(error.message || "Demo proof could not be loaded.");
    }

    try {
      record.issuerRegistry = await fetchFirstJson(DEMO_ISSUER_REGISTRY_URLS);
      diagnostics.registryLoaded = true;
    } catch (error) {
      record.issuerRegistry = null;
      diagnostics.warnings.push(error.message || "Demo issuer registry could not be loaded.");
    }

    record.diagnostics = diagnostics;
    return record;
  }

  function base64UrlToBytes(value) {
    const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const binary = window.atob(padded);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }

  function canonicalize(value) {
    if (value === null) return "null";
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number") {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        throw new Error("This proof profile rejects non-integer numbers.");
      }
      if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
        throw new Error("This proof profile rejects unsafe integers.");
      }
      return String(value);
    }
    if (typeof value === "string") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
    if (typeof value === "object") {
      const keys = Object.keys(value).sort((a, b) => {
        const len = Math.min(a.length, b.length);
        for (let i = 0; i < len; i += 1) {
          const aa = a.charCodeAt(i);
          const bb = b.charCodeAt(i);
          if (aa !== bb) return aa - bb;
        }
        return a.length - b.length;
      });
      return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
    }
    throw new Error("Unsupported value in proof canonicalization.");
  }

  async function sha256Hex(value) {
    const bytes = new TextEncoder().encode(canonicalize(value));
    const digest = await window.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  async function verifyDemoProof(record) {
    const proof = record.proof;
    const issuerRegistry = record.issuerRegistry;

    if (!proof || !issuerRegistry) {
      return { state: "UNAVAILABLE", reason: "No proof material is published for this record." };
    }
    if (proof.resource_id !== record.identity.nothing_id || proof.resource_type !== "identity") {
      return { state: "INVALID", reason: "Proof resource does not match the displayed identity." };
    }

    const calculatedHash = await sha256Hex(record.identity);
    if (calculatedHash !== proof.resource_hash) {
      return {
        state: "INVALID",
        reason: "The resource hash does not match the published identity record.",
        calculatedHash
      };
    }

    const issuerId = proof.issuer && proof.issuer.issuer_id;
    const keyId = proof.issuer && proof.issuer.key_id;
    const issuer = (issuerRegistry.issuers || []).find((item) => item.issuer_id === issuerId);
    const key = issuer && (issuer.keys || []).find((item) => item.key_id === keyId);

    if (!issuer || !key) {
      return { state: "INVALID", reason: "The proof issuer/key is not present in the published registry." };
    }
    if (!["ACTIVE", "DEMO"].includes(issuer.status) || key.status !== "ACTIVE") {
      return {
        state: "INVALID",
        reason: "The proof issuer or key is not active.",
        calculatedHash,
        issuerId,
        keyId
      };
    }

    const created = new Date(proof.proof?.created || "");
    const validFrom = key.valid_from ? new Date(key.valid_from) : null;
    const validUntil = key.valid_until ? new Date(key.valid_until) : null;
    if (Number.isNaN(created.getTime())) {
      return {
        state: "INVALID",
        reason: "The proof creation timestamp is invalid.",
        calculatedHash,
        issuerId,
        keyId
      };
    }
    if (validFrom && created < validFrom) {
      return {
        state: "INVALID",
        reason: "The proof was created before the issuer key became valid.",
        calculatedHash,
        issuerId,
        keyId
      };
    }
    if (validUntil && created > validUntil) {
      return {
        state: "INVALID",
        reason: "The proof was created after the issuer key expired.",
        calculatedHash,
        issuerId,
        keyId
      };
    }

    const signingDocument = {
      envelope_id: proof.envelope_id,
      version: proof.version,
      resource_type: proof.resource_type,
      resource_id: proof.resource_id,
      resource_hash: proof.resource_hash,
      issuer: proof.issuer,
      proof: {
        type: proof.proof.type,
        created: proof.proof.created,
        proof_purpose: proof.proof.proof_purpose
      }
    };

    if (!window.crypto || !window.crypto.subtle) {
      return {
        state: "UNAVAILABLE",
        reason: "Web Crypto is unavailable in this browser.",
        calculatedHash,
        issuerId,
        keyId
      };
    }

    try {
      const publicKey = await window.crypto.subtle.importKey(
        "raw",
        base64UrlToBytes(key.public_key),
        { name: "Ed25519" },
        false,
        ["verify"]
      );
      const validSignature = await window.crypto.subtle.verify(
        { name: "Ed25519" },
        publicKey,
        base64UrlToBytes(proof.proof.signature),
        new TextEncoder().encode(canonicalize(signingDocument))
      );

      return {
        state: validSignature ? "VALID" : "INVALID",
        reason: validSignature
          ? "SHA-256 resource binding and Ed25519 signature verified in this browser."
          : "Ed25519 signature verification failed.",
        calculatedHash,
        issuerId,
        keyId,
        checks: {
          resource_matches: true,
          resource_hash_matches: calculatedHash === proof.resource_hash,
          issuer_registered: true,
          key_active: true,
          key_lifecycle_valid: true,
          signature_valid: validSignature
        }
      };
    } catch (error) {
      return {
        state: "UNAVAILABLE",
        reason: "This browser could not execute Ed25519 verification. The signed envelope remains available for independent verification.",
        calculatedHash,
        issuerId,
        keyId
      };
    }
  }

  function renderProof(result) {
    const state =
      result?.state ||
      (result?.valid === true
        ? "VALID"
        : result?.valid === false
          ? "INVALID"
          : "UNAVAILABLE");
    const status = $("#proof-status");
    status.textContent = state;
    status.className =
      "status " +
      (state === "VALID"
        ? "status-ok"
        : state === "INVALID"
          ? "status-bad"
          : "status-neutral");

    const checkLabels = {
      resource_matches: "Resource matches",
      resource_hash_matches: "Resource hash matches",
      issuer_registered: "Issuer registered",
      key_active: "Signing key active",
      key_lifecycle_valid: "Key lifecycle valid",
      signature_valid: "Ed25519 signature valid"
    };
    const checks = result?.checks
      ? Object.entries(result.checks)
          .map(([key, value]) => {
            const label = checkLabels[key] || key;
            return label + ": " + (value ? "PASS" : "FAIL");
          })
          .join(" · ")
      : "—";

    const details = $("#proof-details");
    const rows = [
      ["Resource hash", result?.calculatedHash || result?.resource_hash || "—"],
      ["Issuer", result?.issuerId || result?.issuer_id || "—"],
      ["Key", result?.keyId || result?.key_id || "—"],
      ["Checks", checks],
      ["Result", result?.reason || "—"]
    ];
    details.innerHTML = rows
      .map(
        ([label, value]) =>
          '<div class="proof-row"><span>' +
          escapeHtml(label) +
          "</span><code>" +
          escapeHtml(value) +
          "</code></div>"
      )
      .join("");
  }

  function showState({ loading, result, notFound }) {
    $("#loading").hidden = !loading;
    $("#result").hidden = !result;
    $("#not-found").hidden = !notFound;
    if (!notFound) $("#retry").hidden = true;
  }

  async function render(record) {
    const identity = record.identity;
    const events = record.events;
    const recordMetadata = record.recordMetadata || {};
    const isPublicSourceResearch = recordMetadata.classification === "public_source_research";
    const evidenceById = new Map(
      record.evidence.map((item) => [item.evidence_id || item.id, item])
    );
    const procedures = new Map(
      record.procedures.map((procedure) => [
        `${procedure.id}@@${procedure.version}`,
        procedure
      ])
    );

    $("#identity-id").textContent = identity.id || identity.nothing_id;
    $("#identity-name").textContent =
      identity.subject?.name || "Unnamed subject";
    $("#identity-type").textContent =
      (identity.subject?.type || "unknown type").replaceAll("_", " ");

    const claims = identity.claims || [];
    const summary = isPublicSourceResearch
      ? { label: "AWAITING COMPANY CONFIRMATION", className: "status-warn" }
      : window.VERQIVIA_VERIFICATION_STATE.deriveRecordState(
          claims,
          identity.revocation?.status
        );

    const stateEl = $("#record-state");
    stateEl.textContent = summary.label;
    stateEl.className = "status " + summary.className;

    const badge = $("#data-mode");
    badge.textContent = isPublicSourceResearch
      ? "PUBLIC-SOURCE RESEARCH"
      : record.liveError
        ? "DEMO FALLBACK"
        : recordMetadata.classification === "signed_synthetic_demo"
          ? "LIVE API · SYNTHETIC FIXTURE"
          : record.mode === "live"
            ? "LIVE API"
            : "SIGNED SYNTHETIC DEMO";

    const mismatches = record.mode === "demo"
      ? claims.filter((claim) => {
          const event = currentEvent(events, claim.claim_id);
          return event && event.result.status !== claim.status;
        })
      : [];

    const warning = $("#consistency-warning");
    if (mismatches.length) {
      warning.hidden = false;
      warning.innerHTML =
        "<strong>Status synchronization note.</strong>" +
        "<p>The demo identity record and its current verification event disagree for " +
        escapeHtml(mismatches.map((claim) => claim.claim_id).join(", ")) +
        ". VERQIVIA exposes the mismatch instead of silently rewriting the identity record.</p>";
    } else {
      warning.hidden = true;
      warning.textContent = "";
    }

    $("#claims").innerHTML = claims
      .map((claim) => {
        const event = claim.current_verification
          ? {
              result: { status: claim.current_verification.status },
              evidence: claim.current_verification.evidence_ids || [],
              occurred_at: claim.current_verification.occurred_at,
              event_id: claim.current_verification.event_id
            }
          : currentEvent(events, claim.claim_id);

        const eventStatus = event?.result?.status;
        const currentStatus = eventStatus || claim.status || claim.recorded_status || "UNKNOWN";
        const recordedStatus = claim.recorded_status || claim.status || "UNKNOWN";
        const evidenceIds = [...new Set(
          events
            .filter((item) => item.claim_id === (claim.claim_id || claim.id))
            .flatMap((item) => item.evidence || [])
        )];
        const provenance = window.VERQIVIA_VERIFICATION_STATE.deriveEvidenceProvenance(
          evidenceIds,
          record.evidence
        );
        const freshnessEvent = currentEvent(events, claim.claim_id || claim.id);
        const freshnessProcedure = freshnessEvent?.procedure
          ? procedures.get(`${freshnessEvent.procedure.id}@@${freshnessEvent.procedure.version}`)
          : null;
        const freshness = window.VERQIVIA_VERIFICATION_STATE.deriveEvidenceFreshness(
          freshnessEvent?.evidence || [],
          record.evidence,
          freshnessProcedure
        );
        const validityState = window.VERQIVIA_VERIFICATION_STATE.deriveValidityState(claim);
        const claimBadge = window.VERQIVIA_VERIFICATION_STATE.deriveClaimStatusBadge(
          currentStatus,
          validityState
        );
        const reviewEnd = claim.valid_until || claim.validity?.valid_until;
        const validUntil = reviewEnd
          ? `<span>Review window ends: ${escapeHtml(formatDate(reviewEnd))}</span>`
          : "";

        return `
          <article class="claim-card">
            <div class="claim-top">
              <span class="claim-id">${escapeHtml(
                claim.claim_id || claim.id
              )}</span>
              <span class="status ${claimBadge.className}">${escapeHtml(
                claimBadge.label
              )}</span>
            </div>
            <p class="claim-statement">${escapeHtml(
              claim.statement
            )}</p>
            <div class="meta-line">
              <span>Recorded: ${escapeHtml(recordedStatus)}</span>
              <span>Current event: ${escapeHtml(eventStatus || "NONE")}</span>
              <span>Evidence: ${evidenceIds.length}</span>
              <span class="status ${provenance.className}" title="${escapeHtml(provenance.missingFields.join("; "))}">Source details: ${escapeHtml(provenance.label)}</span>
              <span class="status ${freshness.className}" title="${escapeHtml(freshness.details.map((item) => item.evidence_id + ": " + item.state).join("; "))}">Source freshness: ${escapeHtml(freshness.label)}</span>
              <span class="status ${statusClass(validityState)}">Validity: ${escapeHtml(validityState)}</span>
              ${validUntil}
            </div>
          </article>`;
      })
      .join("");

    const sortedEvents = [...events].sort(
      (a, b) =>
        new Date(a.occurred_at) - new Date(b.occurred_at)
    );

    $("#timeline").innerHTML = sortedEvents
      .map((event) => {
        const procedure = procedures.get(
          `${event.procedure?.id}@@${event.procedure?.version}`
        );
        const evidenceNames = (event.evidence || []).map((id) => {
          const item = evidenceById.get(id);
          const label = `${id} — ${item?.source?.title || item?.type || "evidence"}`;
          let safeUrl = "";
          try {
            const parsedUrl = new URL(item?.source?.reference || "");
            if (parsedUrl.protocol === "https:") safeUrl = parsedUrl.href;
          } catch {}
          return safeUrl
            ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
            : escapeHtml(label);
        });

        return `
          <article class="event">
            <div class="event-dot" aria-hidden="true"></div>
            <div class="event-body">
              <div class="claim-id">
                ${escapeHtml(event.id || event.event_id)} ·
                ${escapeHtml(formatDate(event.occurred_at))}
              </div>
              <h3>
                ${escapeHtml(event.result?.status || "UNKNOWN")} —
                ${escapeHtml(event.result?.scope || "No declared scope")}
              </h3>
              <p>${escapeHtml(
                event.result?.reason || "No additional reason recorded."
              )}</p>
              <div class="event-meta">
                <span>Claim: ${escapeHtml(event.claim_id)}</span>
                <span>Procedure: ${escapeHtml(
                  `${event.procedure?.id || "unknown"}@${event.procedure?.version || "?"}`
                )}</span>
                <span>Verifier: ${escapeHtml(
                  event.verifier?.type || "not specified"
                )}</span>
                <span>Evidence: ${evidenceNames.join("; ") || "none"}</span>
                ${event.supersedes
                  ? `<span>Supersedes: ${escapeHtml(
                      event.supersedes
                    )}</span>`
                  : ""}
                ${procedure
                  ? `<span>Procedure status: ${escapeHtml(
                      procedure.status
                    )}</span>`
                  : ""}
              </div>
            </div>
          </article>`;
      })
      .join("");

    $("#raw-json").textContent = JSON.stringify(
      {
        identity,
        record_metadata: recordMetadata,
        verification_events: events,
        evidence: record.evidence,
        procedures: record.procedures,
        proof: record.proof || null
      },
      null,
      2
    );

    const proofResult = isPublicSourceResearch
      ? {
          state: "UNAVAILABLE",
          reason: "No SpaceX-issued or SpaceX-authorized cryptographic proof is published for this record. Public-source claims do not establish SpaceX endorsement, representational authority, or live domain control."
        }
      : record.mode === "demo"
        ? await verifyDemoProof(record)
        : record.proofVerification || {
            state: "UNAVAILABLE",
            reason: "The current API view does not publish a proof verification result."
          };

    renderProof(proofResult);
    window.VERQIVIA_COMPANY_REVIEW?.mount(record);

    const profileLink = $("#profile-link");
    if (profileLink) {
      profileLink.href =
        record.mode === "live" && API_BASE
          ? API_BASE + "/v1/identity/" + encodeURIComponent(record.nothingId) + "/profile"
          : recordMetadata.profile_url || "./data/portable-profile-demo.json";
    }

    const sourceNote = $("#source-note");
    if (isPublicSourceResearch) {
      sourceNote.hidden = false;
      sourceNote.textContent = recordMetadata.notice ||
        "Independent public-source research record; not issued, signed, approved, endorsed, or authorized by SpaceX.";
      if (record.liveError) {
        sourceNote.textContent += " The live API was unavailable; the page is displaying the static public-source research record.";
      }
    } else if (record.liveError) {
      sourceNote.hidden = false;
      sourceNote.textContent =
        "Live API was unavailable, so this page is showing the synthetic demo record instead. " +
        record.liveError;
    } else if (record.mode === "demo" && record.diagnostics?.warnings?.length) {
      sourceNote.hidden = false;
      sourceNote.textContent =
        record.diagnostics.warnings.join(" ") +
        " The identity record remains available; proof status is shown separately.";
    } else {
      sourceNote.hidden = true;
      sourceNote.textContent = "";
    }

    showState({ loading: false, result: true, notFound: false });
  }

  async function load() {
    const requested = new URLSearchParams(window.location.search).get("id") || "";
    const resolved = resolveRequestedRecord(requested);
    const nothingId = resolved.id;

    $("#search-id").value = resolved.input;

    if (!requested.trim()) {
      $("#select-record").hidden = false;
      showState({ loading: false, result: false, notFound: false });
      return;
    }
    $("#select-record").hidden = true;

    if (!nothingId) {
      $("#not-found-title").textContent = "Record name or ID not recognized.";
      $("#not-found-detail").textContent =
        "Use SpaceX for the public-source research record or a VERQIVIA ID such as NTH-000001.";
      $("#retry").hidden = true;
      showState({ loading: false, result: false, notFound: true });
      return;
    }

    $("#retry").hidden = false;
    showState({ loading: true, result: false, notFound: false });

    try {
      if (API_BASE) {
        try {
          await render(await loadLive(nothingId));
          return;
        } catch (liveError) {
          const demo = await loadDemo(nothingId);
          if (demo) {
            demo.liveError = liveError && liveError.message
              ? liveError.message
              : "The live API request failed.";
            await render(demo);
            return;
          }
          throw liveError;
        }
      }

      const demo = await loadDemo(nothingId);
      if (!demo) {
        $("#not-found-title").textContent = "Record not found in the current demo.";
        $("#not-found-detail").textContent =
          "Try SpaceX for the public-source research record or NTH-000001 for the signed synthetic fixture.";
        showState({ loading: false, result: false, notFound: true });
        return;
      }
      await render(demo);
    } catch (error) {
      $("#not-found-title").textContent = "Unable to load the verification record.";
      $("#not-found-detail").textContent =
        error.message || "An unexpected verification error occurred.";
      $("#retry").hidden = false;
      showState({ loading: false, result: false, notFound: true });
    }
  }

  $("#copy-link")?.addEventListener("click", async () => {
    const target = window.location.href;
    const state = $("#copy-state");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(target);
      state.hidden = false;
      state.textContent = "Verification link copied.";
    } catch (error) {
      state.hidden = false;
      state.textContent = error.message || "The verification link could not be copied.";
    }
  });

  $("#retry")?.addEventListener("click", () => load());

  $("#view-spacex-example")?.addEventListener("click", () => {
    $("#search-id").value = "SpaceX";
    window.history.replaceState({}, "", "?id=SpaceX");
    load();
  });

  $("#search-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const id = $("#search-id").value.trim();
    window.history.replaceState(
      {},
      "",
      `?id=${encodeURIComponent(id)}`
    );
    load();
  });

  if (document.body.dataset.page === "verify") {
    load();
  }
})();