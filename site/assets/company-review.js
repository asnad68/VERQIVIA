(function () {
  "use strict";

  const DECISIONS = new Set(["confirm", "correction", "unable"]);

  function requiredText(value, label, maxLength) {
    const normalized = String(value == null ? "" : value).trim();
    if (!normalized) throw new Error(label + " is required.");
    if (normalized.length > maxLength) {
      throw new Error(label + " must be no more than " + maxLength + " characters.");
    }
    return normalized;
  }

  function buildReviewResponse(input) {
    const data = input || {};
    const organization = requiredText(data.organization, "Organization", 180);
    const recordId = requiredText(data.recordId, "VERQIVIA record ID", 40);
    const recordUrl = requiredText(data.recordUrl, "Record URL", 500);
    const reviewerName = requiredText(data.reviewerName, "Reviewer name", 120);
    const reviewerRole = requiredText(data.reviewerRole, "Reviewer role", 120);
    const responses = Array.isArray(data.responses) ? data.responses : [];

    if (!responses.length) throw new Error("At least one claim must be reviewed.");

    const normalized = responses.map((item, index) => {
      const claimId = requiredText(item && item.claimId, "Claim ID", 80);
      const statement = requiredText(item && item.statement, "Claim statement", 1200);
      const decision = String(item && item.decision || "");
      if (!DECISIONS.has(decision)) {
        throw new Error("Choose a review decision for claim " + claimId + ".");
      }
      const correction = String(item && item.correction || "").trim();
      if (decision === "correction" && !correction) {
        throw new Error("A proposed correction is required for claim " + claimId + ".");
      }
      if (correction.length > 1500) {
        throw new Error("The proposed correction for claim " + claimId + " is too long.");
      }
      return { claimId, statement, decision, correction, index };
    });

    const requiresAuthority = normalized.some((item) => item.decision !== "unable");
    const authorityConfirmed = data.authorityConfirmed === true;
    if (requiresAuthority && !authorityConfirmed) {
      throw new Error("Confirm the representative-authority statement before confirming or correcting claims.");
    }

    const decisionLabels = {
      confirm: "CONFIRM AS WRITTEN",
      correction: "CORRECTION REQUESTED",
      unable: "UNABLE TO CONFIRM"
    };
    const reviewedAt = data.reviewedAt
      ? requiredText(data.reviewedAt, "Review date", 80)
      : new Date().toISOString();

    const lines = [
      "VERQIVIA — ORGANIZATION CLAIM REVIEW",
      "This is a manual review response. It is not a request for endorsement of VERQIVIA.",
      "",
      "Organization: " + organization,
      "VERQIVIA record: " + recordId,
      "Record URL: " + recordUrl,
      "Review submitted on: " + reviewedAt,
      "Reviewer name: " + reviewerName,
      "Reviewer role/function: " + reviewerRole,
      "Authorized to make this statement on behalf of the organization: " +
        (authorityConfirmed ? "YES — self-declared by the reviewer" : "NOT DECLARED"),
      "",
      "CLAIM-BY-CLAIM RESPONSE"
    ];

    normalized.forEach((item, index) => {
      lines.push(
        "",
        (index + 1) + ". " + item.claimId,
        "Published statement: " + item.statement,
        "Response: " + decisionLabels[item.decision]
      );
      if (item.decision === "correction") {
        lines.push("Proposed correction: " + item.correction);
      }
    });

    lines.push(
      "",
      "SCOPE AND LIMITATIONS",
      "This response applies only to the claims listed above. It does not imply endorsement of VERQIVIA, its software, its operators, or any unrelated claim.",
      "The reviewer’s name, role and authority have not been independently authenticated by this form. VERQIVIA must validate the sender and the reviewer’s authority before recording any company-confirmed status.",
      "Preparing this text does not send it, submit it to VERQIVIA, or change the public record. The reviewer must send it by replying to the original review invitation or through a separately agreed official contact route."
    );

    return lines.join("\n");
  }

  function createElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function mount(record) {
    if (typeof document === "undefined") return;
    const panel = document.getElementById("company-review-panel");
    if (!panel) return;

    const metadata = record && record.recordMetadata || {};
    const isPublicResearch = metadata.classification === "public_source_research";
    if (!isPublicResearch) {
      panel.hidden = true;
      return;
    }

    const identity = record.identity || {};
    const claims = Array.isArray(identity.claims) ? identity.claims : [];
    const organization = identity.subject && identity.subject.name || "Organization";
    const recordId = identity.id || identity.nothing_id || record.nothingId || "UNSPECIFIED";
    const claimList = document.getElementById("company-review-claims");
    const reviewerName = document.getElementById("company-review-name");
    const reviewerRole = document.getElementById("company-review-role");
    const authority = document.getElementById("company-review-authorized");
    const generateButton = document.getElementById("company-review-generate");
    const responseBox = document.getElementById("company-review-response");
    const copyButton = document.getElementById("company-review-copy");
    const status = document.getElementById("company-review-status");

    if (!claimList || !reviewerName || !reviewerRole || !authority ||
        !generateButton || !responseBox || !copyButton || !status) return;

    claimList.replaceChildren();
    responseBox.value = "";
    responseBox.hidden = true;
    copyButton.hidden = true;
    status.textContent = "";
    reviewerName.value = "";
    reviewerRole.value = "";
    authority.checked = false;

    const entries = [];
    claims.forEach((claim, index) => {
      const claimId = String(claim.claim_id || claim.id || ("CLAIM-" + (index + 1)));
      const statement = String(claim.statement || "No claim statement is available.");
      const article = createElement("article", "company-review-claim");
      const heading = createElement("strong", "company-review-claim-id", claimId);
      const statementNode = createElement("p", "company-review-claim-statement", statement);
      const selectLabel = createElement("label", "", "Your response");
      const select = createElement("select", "company-review-decision");
      select.setAttribute("aria-label", "Review decision for " + claimId);

      [
        ["", "Choose a response"],
        ["confirm", "Confirm this statement as written"],
        ["correction", "Request a correction"],
        ["unable", "Unable to confirm"]
      ].forEach(([value, label]) => {
        const option = createElement("option", "", label);
        option.value = value;
        select.appendChild(option);
      });

      const correctionLabel = createElement("label", "company-review-correction-label", "Suggested corrected wording");
      const correction = createElement("textarea", "company-review-correction");
      correction.rows = 3;
      correction.maxLength = 1500;
      correction.placeholder = "Enter the wording the organization considers accurate.";
      correction.hidden = true;
      correctionLabel.hidden = true;
      correctionLabel.appendChild(correction);

      selectLabel.appendChild(select);
      article.append(heading, statementNode, selectLabel, correctionLabel);
      claimList.appendChild(article);

      select.addEventListener("change", () => {
        const needsCorrection = select.value === "correction";
        correction.hidden = !needsCorrection;
        correctionLabel.hidden = !needsCorrection;
        responseBox.hidden = true;
        copyButton.hidden = true;
        status.textContent = "";
      });
      correction.addEventListener("input", () => {
        responseBox.hidden = true;
        copyButton.hidden = true;
        status.textContent = "";
      });

      entries.push({ claimId, statement, select, correction });
    });

    panel.hidden = false;
    generateButton.addEventListener("click", () => {
      try {
        const responses = entries.map((entry) => ({
          claimId: entry.claimId,
          statement: entry.statement,
          decision: entry.select.value,
          correction: entry.correction.value
        }));
        const response = buildReviewResponse({
          organization,
          recordId,
          recordUrl: window.location.href.split("#")[0],
          reviewerName: reviewerName.value,
          reviewerRole: reviewerRole.value,
          authorityConfirmed: authority.checked,
          responses
        });
        responseBox.value = response;
        responseBox.hidden = false;
        copyButton.hidden = false;
        status.textContent =
          "Response prepared. Nothing has been sent and the public record has not changed. Copy this text and reply to the original invitation email.";
      } catch (error) {
        responseBox.hidden = true;
        copyButton.hidden = true;
        status.textContent = error.message || "The review response could not be prepared.";
      }
    });

    copyButton.addEventListener("click", async () => {
      if (!responseBox.value) return;
      try {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          throw new Error("Clipboard access is unavailable. Select the response text and copy it manually.");
        }
        await navigator.clipboard.writeText(responseBox.value);
        status.textContent = "Response text copied. Paste it into your reply to the original invitation email.";
      } catch (error) {
        responseBox.focus();
        responseBox.select();
        status.textContent = error.message || "Select the response text and copy it manually.";
      }
    });
  }

  const api = { buildReviewResponse, mount };
  if (typeof window !== "undefined") window.VERQIVIA_COMPANY_REVIEW = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
