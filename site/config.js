// Deployment configuration for the public VERQIVIA web application.
window.NOTHING_API_BASE = "https://verqivia-company-review.asnad-jajarm.workers.dev";
// The same Worker now serves persisted identity, evidence, verification-event, procedure and proof reads.\n// General organization enrollment still requires its separate authentication/write gate.
window.NOTHING_ENROLLMENT_API_BASE = "";
// Live Cloudflare Worker origin for company-review status and the controlled review page.
// Public organization invitations remain disabled by the server-side feature flag; synthetic QA is separate.
// Keep the general identity/enrollment API origin below blank until that API is actually deployed.
window.NOTHING_COMPANY_REVIEW_API_BASE = "https://verqivia-company-review.asnad-jajarm.workers.dev";
// Wallet access is fail-closed by default. Enable only after deployment security review
// and after the public domain has been manually reviewed for MetaMask/Blockaid safety.
window.NOTHING_WALLET_ENABLED = false;

// Official organization registration is fail-closed until the real API and Google/WALLET auth are configured.
window.NOTHING_IDENTITY_CONTROL_ENABLED = false;
window.NOTHING_GOOGLE_CLIENT_ID = "";
window.NOTHING_WALLET_AUTH_ENABLED = false;

// Organization registration and membership use DNS TXT plus short-lived email-code sessions.
window.NOTHING_ORGANIZATION_SELF_SERVICE_ENABLED = true;
