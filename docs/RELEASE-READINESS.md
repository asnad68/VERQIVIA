# VERQIVIA Release Readiness

**Purpose:** one place to distinguish verified engineering work from capabilities that still need external infrastructure.

## Deployment snapshot (last checked: 23 December 2026)

- **Public website:** the GitHub Pages deployment workflow run [#138](https://github.com/asnad68/VERQIVIA/actions/runs/51405756515) completed successfully. Its smoke-test job checks the published demo assets and cryptographic signature.
- **Verify Web:** the public site contains a human-facing identity/claim viewer, a synthetic signed proof, and a public-source SpaceX research record. The SpaceX example is not an official company confirmation, partnership, or endorsement.
- **Company-review API:** the Cloudflare Worker and D1 database are deployed at `https://verqivia-company-review.asnad-jajarm.workers.dev`. Deployment run [#16](https://github.com/asnad68/VERQIVIA/actions/runs/51405654689) passed Worker/D1 readiness, canonical-domain CORS, public status, and authenticated-admin checks. This Worker provides the company-review/status/mailbox-code/operator-review boundary only; it is not the general identity-enrollment API.
- **Automated validation:** the exact current commit passed [VERQIVIA Tests run #1041](https://github.com/asnad68/VERQIVIA/actions/runs/51404377662). The test, PostgreSQL integration, and container-build jobs all completed successfully.
- **Live email test:** the private synthetic QA run sent a review link, and the configured Gmail inbox also contained the separately requested OTP email. The mailbox owner located the message. The full browser submission of a fresh code and resulting `RESPONSE_RECEIVED_UNVERIFIED` state have **not** yet been confirmed. This is a private synthetic test, not a company invitation.
- **Public organization invitations:** still disabled. `NOTHING_COMPANY_REVIEW_ENABLED=false`. No real company has been contacted by this workflow, and no public invitation flow has been opened.
- **General identity/enrollment API:** **not live**. In `site/config.js`, `NOTHING_API_BASE` and `NOTHING_ENROLLMENT_API_BASE` remain blank. The separate Worker origin is configured only for company-review status and its review flow.
- **Organization Portal:** remains in local-draft mode. `site/portal-config.js` intentionally has blank API/OIDC issuer/client/audience values. Organization identity control and wallet features remain disabled.
- **Render:** the attempted free Blueprint previously returned `need_payment_info`; no Render service or database was created. Do not repeat this attempt or create a paid service without explicit cost approval.
- **Hosting boundary:** no paid infrastructure was added for the current Cloudflare Worker/D1 company-review deployment. Free-tier limits apply; this is a controlled pilot component, not a high-availability production guarantee.

## What is complete — and what is not

The repository has a substantial **identity/verification core**: versioned identity and claim schemas, evidence and verification-event models, procedures, portable profiles, cryptographic proof generation/verification, a public Verify Web, API contracts, reference persistence adapters, and automated tests. The public demo proves the browser-side inspection path using synthetic data.

The current live infrastructure is narrower than the full product:
- **Live:** static public Verify Web and its demo; company-review Worker/D1 for public status and controlled review endpoints; private synthetic email link/code route.
- **Not live:** the general identity/enrollment API, authenticated organization registration, live multi-tenant Portal, and a production organization self-service workflow.
- **Not enabled by design:** public company invitations, wallet login, payments, and automatic outreach.

A successful Worker deployment or a received mailbox code is not proof that the entire VERQIVIA identity platform is complete. Mailbox access proves access to that mailbox only; organization authority and each claim still need independent evidence and review.

## Frozen first-release scope

Keep the first externally demonstrable release focused on one workflow:

1. **Identity:** a stable VERQIVIA identifier and canonical portable profile.
2. **Claim:** a set of separately scoped statements, each with its own status.
3. **Evidence:** traceable source, method, scope, timestamp and integrity reference for each claim.
4. **Verification:** reproducible procedure and cryptographic proof validation; cryptographic validity must not be presented as proof that an external statement is true.
5. **Lifecycle:** append-only verification events, expiry, supersession and revocation.
6. **Presentation:** the same record is understandable in Verify Web and retrievable as machine-readable JSON.

Payments, XRPL settlement, wallet sign-in, broad public registration, bulk company directories, automatic company outreach, and production PQC migration are outside this first-release scope. They must not delay the identity/claim/evidence lifecycle.

## Remaining release gates

1. **Choose and deploy the general identity API path.** The current Cloudflare Worker is only the company-review service. The existing Python API and PostgreSQL implementation are in the repository but are not connected to the public site. Render is blocked by its billing-information requirement; no paid substitute should be created without explicit approval.
2. **Connect one authorized write path.** An organization or controlled pilot operator must be able to create/update a record and its claims without exposing secrets in browser code. Authentication and actor authorization must be verified server-side.
3. **Connect Verify Web to canonical persisted data.** The public profile, claim statuses, evidence references, verification events and revocation/expiry state must resolve to the same underlying record for both humans and software.
4. **Exercise the full lifecycle with synthetic data.** Create/update, verify, supersede, expire and revoke; prove that an unauthorized actor cannot change a record and that a failed verification never produces a green status.
5. **Complete operational gates before real company data:** key custody/rotation, database backup and restore, monitoring, rate limits, privacy/legal review, and an independent security review.
6. **Run one voluntary organization pilot.** Validate the representative's authority and the exact claims in scope before any public `COMPANY_CONFIRMED` state. No company should be contacted automatically.

The next engineering work should address gates 1–4 in that order. Do not spend more time repeating provider-email smoke tests unless a concrete failure is observed or a pilot needs a fresh test.

## Release gates — keep these fail-closed

1. **Choose the intended API:** use the Cloudflare Worker route for the company-review/email endpoints only; the original Render/Supabase guide remains a separate, not-yet-deployed path for the full PostgreSQL-backed enrollment API. Do not retry the configured Render blueprint until `need_payment_info` is resolved.
2. **Secrets:** set deployment credentials only in GitHub Actions Secrets and Cloudflare Worker secrets. `RESEND_API_KEY` is optional for initial Worker/D1 deployment; without it, email remains unavailable and the provider smoke test is skipped. Never commit secrets, paste them into an issue, or send them in chat.
3. **Deployment:** add the documented GitHub Actions secrets, then manually run `Deploy free Cloudflare company-review API`. Verify `/readyz` returns `status=ready` and `database=true`.
4. **Email sender:** use the Resend `onboarding@resend.dev` sender only for isolated tests. For organization outreach, verify a sender domain that VERQIVIA controls, configure the exact SPF/DKIM records, and prove a test message reached the controlled inbox.
5. **Public configuration:** the deployment workflow connects the public status page only after the Worker is deployed and ready. It must show explicit not-requested/unavailable states and never invent a live confirmation.
6. **Real smoke test:** confirm inbox receipt and provider logs; exercise invitation expiry, wrong-domain email, wrong/reused code, duplicate response, and claim-by-claim choices against the deployed database.
7. **Authority review:** a domain mailbox code is not proof of legal identity or authority. Before publishing a company-confirmed label, an operator must independently validate the reviewer and authority, record supporting evidence and a review note, approve only claims explicitly confirmed, and set a finite expiry. Test revocation and expiry publicly.
8. **Outreach:** only after gates 1–7 pass may an invitation be manually addressed to an official organizational contact. Sending or opening a message must never turn a record green.

## Claim language

VERQIVIA is an experimental verification-layer project, not a government registry, legal certification service, trademark register, or universal authenticity guarantee. A confirmed label applies only to the listed claim(s), method, evidence and validity window. Product catalogue matches, domain control, mailbox access and physical-item authenticity are separate claims.

## Evidence links

- [GitHub repository](https://github.com/asnad68/VERQIVIA)
- [Public website](https://asnad68.github.io/VERQIVIA/)
- [Cloudflare Free company-review deployment](CLOUDFLARE-FREE-COMPANY-REVIEW.md)
- [Original full-backend free-tier deployment guide](FREE-TIER-DEPLOYMENT.md)
- [Company confirmation outreach policy](COMPANY-CONFIRMATION-OUTREACH.md)
- [Product authenticity search proposal](PRODUCT-AUTHENTICITY-SEARCH.md)
