(() => {
  "use strict";

  const byId = (id) => document.getElementById(id);
  const form = byId("support-interest-form");
  const downloadButton = byId("support-download");
  const copyButton = byId("support-copy");
  const status = byId("support-status");
  const preview = byId("support-preview");
  let requestText = "";
  let requestFile = "";

  function setStatus(message, ok) {
    status.textContent = message;
    status.className = "note " + (ok ? "support-status-ok" : "");
  }

  function buildRequest() {
    const data = {
      format: "VERQIVIA_SPONSORSHIP_ENQUIRY_DRAFT_V1",
      prepared_at_utc: new Date().toISOString(),
      applicant: {
        name: byId("support-name").value.trim(),
        organisation: byId("support-organisation").value.trim(),
        applicant_type: byId("support-role").value,
        country: byId("support-country").value.trim(),
        contact_email: byId("support-email").value.trim()
      },
      interest: byId("support-interest").value,
      message: byId("support-message").value.trim(),
      transmission_status: "NOT_SENT_BY_THIS_WEBSITE",
      note: "This file is an expression of interest only. It is not a funding commitment, investment offer, contract or acceptance by VERQIVIA."
    };
    return [
      "VERQIVIA — SPONSORSHIP / COLLABORATION ENQUIRY",
      "",
      "Name: " + data.applicant.name,
      "Organisation: " + (data.applicant.organisation || "Not specified"),
      "Applicant type: " + data.applicant.applicant_type,
      "Country: " + (data.applicant.country || "Not specified"),
      "Contact email: " + data.applicant.contact_email,
      "Area of interest: " + data.interest,
      "",
      "Proposal:",
      data.message,
      "",
      "Prepared locally: " + data.prepared_at_utc,
      "Status: NOT SENT — this file must be shared separately by the applicant.",
      "",
      data.note
    ].join("\n");
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    try {
      requestText = buildRequest();
      requestFile = requestText;
      preview.textContent = requestText;
      downloadButton.disabled = false;
      copyButton.disabled = false;
      setStatus("Request prepared on this device only. Nothing has been sent to VERQIVIA.", true);
    } catch (_error) {
      requestText = "";
      requestFile = "";
      downloadButton.disabled = true;
      copyButton.disabled = true;
      setStatus("The request could not be prepared. Please review the fields and try again.", false);
    }
  });

  downloadButton.addEventListener("click", () => {
    if (!requestFile) return;
    const blob = new Blob([requestFile + "\n"], {type: "text/plain;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "verqivia-sponsorship-enquiry.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatus("The request file was generated for download. It has not been transmitted.", true);
  });

  copyButton.addEventListener("click", async () => {
    if (!requestText) return;
    try {
      await navigator.clipboard.writeText(requestText);
      setStatus("Request text copied. It has not been transmitted.", true);
    } catch (_error) {
      setStatus("Clipboard access is unavailable in this browser. Use the download button instead.", false);
    }
  });
})();