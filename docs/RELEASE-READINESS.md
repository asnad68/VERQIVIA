# VERQIVIA Release Readiness

**Purpose:** one place to distinguish verified engineering work from capabilities that still need external infrastructure.

## Deployment snapshot (last checked: 23 December 2026)

- **Public website:** GitHub Pages deploy run [#147](https://github.com/asnad68/VERQIVIA/actions/runs/51423683902) completed successfully at the Verify Web update that distinguishes the live synthetic fixture from public-source research.
- **Verify Web:** the public verifier now reads identities and supporting records from the Cloudflare Worker API rather than relying only on static identity JSON. It still keeps the SpaceX research record separate from the signed synthetic fixture.
- **Persistent identity API:** the Worker now serves public read routes for identities, verification events, evidence, exact procedure versions, cryptographic proofs and Portable Verification Profiles. The API contract and write boundary are documented in [CLOUDFLARE-IDENTITY-API.md](CLOUDFLARE-IDENTITY-API.md).
- **D1 persistence:** migration `0002_identity_api.sql` creates identity, audit, evidence, procedure, event, proof and issuer-registry tables. Worker deployment run [#22](https://github.com/asnad68/VERQIVIA/actions/runs/51423576609) applied the migration, deployed the Worker, passed readiness/CORS/admin checks, and seeded both public demo records.
- **Seeded records:** D1 contains `NTH-000001` (one evidence item, one verification event and its own valid Ed25519 proof) and `NTH-000002` (three public-source evidence items and three source-review events, with no SpaceX-issued proof). The deployment logs confirmed both records were already present at revision 1 when the seed ran again, demonstrating idempotent import.
- **Controlled write path:** `POST /v1/admin/identity/bundle` is available only behind the server-side administrator bearer token. Existing evidence, event, procedure-version and proof identifiers are immutable; updates to an identity require the exact expected revision. This is an operator ingestion route, not a public organization self-service editor.
- **Automated validation:** the current full CI run [#1057](https://github.com/asnad68/VERQIVIA/actions/runs/51423649721) passed its main test job and PostgreSQL integration job. At the last check, the container job had built the API and payment-worker images successfully; the enrollment-gateway image was still building.
- **Live email test:** the private synthetic QA process previously sent the test link and a separate OTP email, and the mailbox owner located the code email. Submitting a fresh code in the browser and confirming the `RESPONSE_RECEIVED_UNVERIFIED` transition has not yet been evidenced. This is separate from the identity API and is not required for public identity reads.
- **Public organization invitations:** disabled. `NOTHING_COMPANY_REVIEW_ENABLED=false`. No real company has been contacted by this workflow; no company has been confirmed.
- **Organization Workspace:** a separate DNS-verified self-service flow is implemented at `/organization.html` and connected to the existing Worker/D1. It supports domain TXT challenge, same-domain email OTP, short-lived memory-only sessions, OWNER/ADMIN/EDITOR/REVIEWER roles, invitations, profile revisions and audit history. It does not provide legal-entity or representative-authority verification. Live security-boundary smoke checks are being added to deployment; see [ORGANIZATION-WORKSPACE.md](ORGANIZATION-WORKSPACE.md). The older `site/portal-config.js` pilot portal remains draft-only and has no OIDC issuer/client/audience configuration.
- **General enrollment API:** not connected to the public site. `NOTHING_ENROLLMENT_API_BASE` remains blank; the Cloudflare Worker identity read API does not claim to implement the broader Python enrollment/authentication API.
- **Render:** the attempted free Blueprint previously returned `need_payment_info`; no Render service or database was created. No paid replacement was created.
- **Hosting boundary:** the current Worker and D1 deployment uses the existing Cloudflare setup; free-tier limits apply. It is a controlled pilot component, not a high-availability production guarantee.

## What is complete — and what is not

The identity/verification core is now connected to a persistent store for the public demo records:

- stable `NTH-XXXXXX` identities and individually scoped claims;
- provenance-linked `EVD-XXXXXX` evidence;
- append-only `VER-XXXXXX` verification-event history;
- versioned procedures and exact-version lookup;
- registered issuer/key lookup and Ed25519 proof verification;
- a portable machine-readable profile derived from the same D1-backed identity;
- Verify Web reads from that API and renders the same canonical record for people;
- an administrator-only ingestion route with revision checks and immutable evidence/event/proof identifiers.

The two demonstration records are now stored in Cloudflare D1 rather than being read only from local site JSON. The signed proof belongs exclusively to the synthetic `NTH-000001` fixture. The SpaceX record remains independent public-source research; it is not issued, signed, approved, endorsed or authorized by SpaceX.

The implementation is **not yet a complete public organization onboarding product**:
- **Enabled in the controlled pilot:** self-service organization registration after DNS TXT and same-domain mailbox checks, OTP login, organization profile editing and scoped team roles through the new Organization Workspace.
- **Not enabled:** OIDC/SSO, wallet login, payments, public company-review invitations and automatic outreach. DNS/mailbox checks do not prove legal identity or authority to represent a company.
- **Not yet independently audited:** production key custody/rotation, database backup/restore, monitoring, rate limits, privacy/legal review and external security assessment.
- **Not yet piloted:** no voluntary real organization has completed a scoped confirmation and authority review.

A mailbox code proves access to a mailbox only. A cryptographically valid proof proves that a key signed a specific resource hash. Neither alone proves the truth of every business claim or the legal authority of a representative.

## Frozen first-release scope

Keep the first externally demonstrable release focused on one workflow:

1. **Identity:** a stable VERQIVIA identifier and canonical portable profile.
2. **Claim:** a set of separately scoped statements, each with its own status.
3. **Evidence:** traceable source, method, scope, timestamp and integrity reference for each claim.
4. **Verification:** reproducible procedure and cryptographic proof validation; cryptographic validity must not be presented as proof that an external statement is true.
5. **Lifecycle:** append-only verification events, expiry, supersession and revocation.
6. **Presentation:** the same record is understandable in Verify Web and retrievable as machine-readable JSON.

Payments, XRPL settlement, wallet sign-in, broad public registration, bulk company directories, automatic company outreach and production PQC migration remain outside this first-release scope. They must not delay the identity/claim/evidence lifecycle.

## Remaining release gates

1. **Authenticated organization writes:** build a separate organization-controlled authentication path (for example OIDC Authorization Code + PKCE) with server-side actor authorization. Do not expose the current administrator token or reuse it in browser code.
2. **Tenant and role boundaries:** add organization ownership/tenant isolation, reviewer roles and authorization checks before enabling self-service editing or onboarding.
3. **Worker lifecycle validation:** test revision updates, event supersession, expiry, revocation, key rotation and rollback behavior directly against the deployed D1 API.
4. **Operational controls:** complete backup/restore, monitoring, rate limiting, retention/deletion policy, privacy/legal review and an independent security review before real company data.
5. **Voluntary pilot:** validate an organization's representative and exact claims in scope before any public `COMPANY_CONFIRMED` state. No organization should be contacted automatically.

The identity API deployment and D1 connection are no longer the blocker. The next engineering priority is an authenticated, organization-scoped write workflow and production governance. Do not restart the email smoke-test loop unless a concrete failure is observed or a pilot needs a fresh test.

## Release gates — keep these fail-closed

1. **Choose the intended API:** use the Cloudflare Worker for the deployed identity read API and company-review/status endpoints. The separate Python/PostgreSQL enrollment API and OIDC registration flow remain undeployed. Do not retry the configured Render blueprint until `need_payment_info` is resolved.
2. **Secrets:** set deployment credentials only in GitHub Actions Secrets and Cloudflare Worker secrets. `RESEND_API_KEY` is optional for initial Worker/D1 deployment; without it, email remains unavailable and the provider smoke test is skipped. Never commit secrets, paste them into an issue, or send them in chat.
3. **Deployment:** add the documented GitHub Actions secrets, then manually run `Deploy free Cloudflare company-review API`. Verify `/readyz`, then confirm the live identity, events, evidence, procedures, profile and proof routes. The deployment workflow now performs these end-to-end checks.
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
- [Cloudflare persistent identity API](CLOUDFLARE-IDENTITY-API.md)
- [Organization Workspace](ORGANIZATION-WORKSPACE.md)
- [Original full-backend free-tier deployment guide](FREE-TIER-DEPLOYMENT.md)
- [Company confirmation outreach policy](COMPANY-CONFIRMATION-OUTREACH.md)
- [Product authenticity search proposal](PRODUCT-AUTHENTICITY-SEARCH.md)
