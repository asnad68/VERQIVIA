# VERQIVIA Release Readiness

**Purpose:** one place to distinguish verified engineering work from capabilities that still need external infrastructure.

## Deployment snapshot (last checked: 1 January 2027)

- **Public website:** GitHub Pages deploy run [#147](https://github.com/asnad68/VERQIVIA/actions/runs/51423683902) completed successfully at the Verify Web update that distinguishes the live synthetic fixture from public-source research.
- **Mobile PWA foundation:** manifest and generated 192/512 PNG icons, install guidance, and a network-only navigation policy with an offline notice are now in the repository. Automated deployment and real-device installation checks remain pending; dynamic verification records are deliberately not cached.
- **Verify Web:** the public verifier now reads identities and supporting records from the Cloudflare Worker API rather than relying only on static identity JSON. It still keeps the SpaceX research record separate from the signed synthetic fixture.
- **Persistent identity API:** the Worker now serves public read routes for identities, verification events, evidence, exact procedure versions, cryptographic proofs and Portable Verification Profiles. The API contract and write boundary are documented in [CLOUDFLARE-IDENTITY-API.md](CLOUDFLARE-IDENTITY-API.md).
- **D1 persistence:** migration `0002_identity_api.sql` creates identity, audit, evidence, procedure, event, proof and issuer-registry tables. Worker deployment run [#22](https://github.com/asnad68/VERQIVIA/actions/runs/51423576609) applied the migration, deployed the Worker, passed readiness/CORS/admin checks, and seeded both public demo records.
- **Seeded records:** D1 contains `NTH-000001` (one evidence item, one verification event and its own valid Ed25519 proof) and `NTH-000002` (three public-source evidence items and three source-review events, with no SpaceX-issued proof). The deployment logs confirmed both records were already present at revision 1 when the seed ran again, demonstrating idempotent import.
- **Controlled write paths:** `POST /v1/admin/identity/bundle` remains an operator-only ingestion route. Separately, organization users can update only their own D1-backed organization profile through short-lived session tokens and role checks. Evidence, events, procedure versions and proofs remain immutable; identity updates require an exact expected revision.
- **Automated validation:** after the Cloudflare reconstruction path fix was merged in [PR #87](https://github.com/asnad68/VERQIVIA/pull/87), the exact `main` commit `e653a0c6d24f2abb6920a2f77b667aeb579d892f` passed the repository test workflow [#53130793404](https://github.com/asnad68/VERQIVIA/actions/runs/53130793404) and Security Analysis [#53130793415](https://github.com/asnad68/VERQIVIA/actions/runs/53130793415). The current complete recovery backup also succeeded in [run #53130793386](https://github.com/asnad68/VERQIVIA/actions/runs/53130793386).
- **Live email test:** the latest Worker deployment skipped its optional provider-email smoke test and synthetic OTP QA invitation because the optional email-test configuration was unavailable. Current end-to-end inbox delivery and the `RESPONSE_RECEIVED_UNVERIFIED` transition are therefore **not verified**. A prior mailbox receipt is historical evidence only, not confirmation of current delivery.
- **Public organization invitations:** disabled. `NOTHING_COMPANY_REVIEW_ENABLED=false`. No real company has been contacted by this workflow; no company has been confirmed.
- **Organization Workspace:** deployed at `/organization.html` and connected to the existing Worker/D1. Worker deployment [#33](https://github.com/asnad68/VERQIVIA/actions/runs/51427656646) passed the live security-boundary checks: unauthenticated workspace access is rejected, public mailbox domains are rejected, and an email/domain mismatch is rejected before creating a record or sending mail. The route supports DNS TXT verification, same-domain email OTP, short-lived memory-only sessions, OWNER/ADMIN/EDITOR/REVIEWER roles, invitations, profile revisions and audit history. It does not verify legal-entity status or representative authority. See [ORGANIZATION-WORKSPACE.md](ORGANIZATION-WORKSPACE.md). The older `site/portal-config.js` pilot portal remains draft-only and has no OIDC issuer/client/audience configuration.
- **General enrollment API:** not connected to the public site. `NOTHING_ENROLLMENT_API_BASE` remains blank; the Cloudflare Worker identity read API does not claim to implement the broader Python enrollment/authentication API.
- **Render:** the attempted free Blueprint previously returned `need_payment_info`; no Render service or database was created. No paid replacement was created.
- **Hosting boundary:** the current Worker and D1 deployment uses the existing Cloudflare setup; free-tier limits apply. It is a controlled pilot component, not a high-availability production guarantee. The latest manual Cloudflare reconstruction attempt [#53192634980](https://github.com/asnad68/VERQIVIA/actions/runs/53192634980) validated and decrypted the export, applied all four migrations in temporary D1, and uploaded a temporary Worker, but encountered Cloudflare API error `10007` during first-deploy subdomain setup. The run report confirms cleanup of both temporary resources and no production changes. The bounded retry fix must be merged and the drill rerun before the recovery gate can be closed.

**Commercial-readiness materials:** the repository now includes a non-confidential [Investor Overview](INVESTOR-OVERVIEW.md) and a bounded [Design-Partner Pilot Proposal](DESIGN-PARTNER-PILOT.md). These are plans for evaluation, not evidence of revenue, customer adoption, funding or an independent audit.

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

The implementation is **not yet a fully audited enterprise organization-onboarding product**:
- **Enabled in the controlled pilot:** self-service organization registration after DNS TXT and same-domain mailbox checks, OTP login, organization profile editing, revision control, team invitations, role-scoped access and audit history through the new Organization Workspace. A successful DNS/mailbox check proves only control of those channels.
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

1. **Identity and account recovery:** design a reviewed ownership-transfer and recovery procedure; consider OIDC/SSO or passkeys as a later sign-in option. The current short-lived email-code session is a controlled pilot mechanism, not enterprise SSO.
2. **Lifecycle validation:** add deployed tests for profile revisions, event supersession, expiry, revocation, domain renewal and key rotation.
3. **Operational controls:** complete backup/restore, monitoring, alerting, rate limiting review, retention/deletion policy, privacy/legal review and an independent security review before collecting consequential company data.
4. **Authority review:** define a human review process for legal-entity status and representative authority; DNS and mailbox checks alone are not sufficient.
5. **Voluntary pilot:** invite one willing organization only after the above gates. No company should be contacted automatically.

The identity API, organization-scoped write workflow and D1 connection are deployed. The next priority is operational hardening, recovery/ownership transfer and a carefully supervised voluntary pilot. Do not re-enable public company-review invitations as a side effect of this organization workspace.

## Release gates — keep these fail-closed

1. **Choose the intended API:** use the Cloudflare Worker for identity reads, organization self-service and company-review/status endpoints. The separate Python/PostgreSQL enrollment API and OIDC/SSO flow remain undeployed. Do not retry the configured Render blueprint until `need_payment_info` is resolved.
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


## Hardening update — 25 December 2026

### Completed in repository and CI
- Added streaming, versioned VERQIVIA backup format v2 using AES-256-GCM, with PBKDF2-HMAC-SHA256 (600,000 iterations), a random salt/nonce, authenticated header, and atomic output only after authentication succeeds.
- Updated manual D1 and Cloudflare configuration backup workflows to use the v2 authenticated encryption helper. Historical v1 artifacts remain unchanged.
- Added an isolated D1 SQL import check for SQLite integrity, foreign keys, core tables, canonical synthetic records, and the separation between the signed synthetic proof and SpaceX public-source research record.
- Added regression tests for wrong passphrases, ciphertext modification, malformed headers, multi-chunk streaming, missing records and broken foreign keys. These tests passed in CI.
- Tightened page CSP to the VERQIVIA Worker origin; the optional Google Identity Services host is allowed only on the registration page.
- Added source-level skip links and landmarks, canonical URLs, no-referrer metadata and noindex directives for private/utility pages.
- Updated the public privacy notice to disclose the current missing controller/contact, retention/deletion and privacy-review arrangements. The organization workspace warns users not to submit confidential or sensitive records during the controlled pilot.

### Still external / not yet evidenced
- A live D1 export using the actual Cloudflare credentials has not yet been completed and the backup/restore process has not been tested against a separate Cloudflare D1 recovery database.
- The Cloudflare configuration backup failure is now localized to the DNS-records endpoint (HTTP 403); Cloudflare documents `DNS Read` as the required least-privilege read scope. The workflow now emits endpoint-specific permission guidance. The later Worker-settings/routes scopes remain untested, and no fresh successful configuration artifact is claimed. See [run #51653507134](https://github.com/asnad68/VERQIVIA/actions/runs/51653507134) and the [production roadmap](PRODUCTION-COMPLETION-ROADMAP.md).
- A production data controller/legal entity, privacy contact, lawful-basis assessment, retention schedule, deletion workflow and subprocessor/data-location inventory still need to be established.
- The current GitHub Pages static host cannot enforce all production HTTP response headers through meta CSP. A response-header-capable production hosting/gateway layer is still needed for those controls.
- No independent penetration test, ASVS assessment, cryptographic key-custody review or human WCAG 2.2 AA audit has been performed.
- The verqivia.ir custom-domain mapping is not certified by the repository deployment result alone; GitHub Pages settings and DNS must be verified separately.


## Production-completion roadmap — 25 December 2026

The nine outstanding workstreams have been promoted to a formal, evidence-driven completion plan:

1. Live D1 export and restore into a separate recovery database.
2. Cloudflare configuration backup, including a successful run after adding the documented least-privilege `DNS Read` permission and validating the later endpoint scopes.
3. Responsible legal entity/data controller, privacy contact, lawful-basis assessment, retention and deletion controls.
4. Independent security assessment and penetration test.
5. Continuous external monitoring, durable outage history and tested automatic alerts.
6. Production OIDC/SSO with strict token validation and organization-level authorization.
7. External verification of GitHub Pages custom-domain and DNS configuration for `verqivia.ir`.
8. A voluntary, written-consent pilot with one real organization and independent authority review.
9. End-to-end migration of the primary proof-signature path to a standardized post-quantum profile, while preserving legacy proof verification.

All nine remain open; the detailed acceptance criteria and dependencies are in [PRODUCTION-COMPLETION-ROADMAP.md](PRODUCTION-COMPLETION-ROADMAP.md). The master [ROADMAP.md](ROADMAP.md) now tracks them as Phase 8. In particular, existing backup utilities and CI tests do not count as a live D1 recovery drill; experimental ML-DSA code does not count as a production post-quantum migration; browser-side status checks do not count as continuous monitoring.

**Release decision:** VERQIVIA remains a controlled pilot / experimental verification infrastructure. Do not describe it as fully production-ready until the required evidence for all nine gates has been reviewed and recorded. Payment and wallet functionality remain disabled.


## Second-audit fixes in repository — 25 December 2026

### Implemented in code / workflow configuration
- Pages and Cloudflare Worker deployment workflows now invoke the reusable full test workflow and require it to pass before deployment.
- Added a scheduled every-six-hours check for the deployed Cloudflare Worker readiness route and the fixed synthetic identity profile. The workflow is configured to create/update a GitHub incident issue on failure and close that incident only after a later successful check. The first valid live check and alert/recovery cycle still need to be verified.
- Organization anonymous mutation routes now use an aggregate per-IP rate limit in addition to the narrower per-domain/email controls. The Worker also has opportunistic TTL cleanup for expired OTP challenges, old sessions, old rate-limit rows, expired invitations, and stale incomplete registrations. These are engineering TTLs, not an approved legal retention policy.
- Organization member role changes, revocations, logout, and invitation/audit lifecycle now use D1 batch writes so state changes and their corresponding audit events are coupled. The company-review OTP and reviewer-response paths were hardened similarly; regression tests include a simulated audit-insert failure.
- Organization invitation URLs preserve a configured GitHub Pages project subpath. The Worker public site origin now uses the known Pages project URL until the custom domain is externally verified.
- Public organization login-start responses now use a consistent shape for known and unknown addresses, reducing email/account enumeration through response-body differences.
- OTP challenges are persisted before attempting email delivery and invalidated on failed/ambiguous delivery; rejected organization OTP attempts increment the limit and append an audit event in one D1 batch, failing closed if the audit cannot be saved.
- The latest regression suite now covers the non-enumerating login response and atomic audit of rejected OTP attempts.
- Added Dependabot update proposals for GitHub Actions, Python, npm and Docker dependencies; added scheduled CodeQL analysis for JavaScript/TypeScript and Python; added CI YAML parsing across workflow files.
- Added `.github/BRANCH-PROTECTION-SETUP.md` and linked it from the README. This is a setup guide only; the actual `main` branch protection rule must still be enabled and verified in GitHub Settings.

### Verification status — checked 25 December 2026
- The latest full repository test workflow passed, including unit tests, PostgreSQL integration tests, and all three container builds: [run #51825277678](https://github.com/asnad68/VERQIVIA/actions/runs/51825277678).
- CodeQL analysis for Python and JavaScript/TypeScript passed on that same current main head: [run #51825277648](https://github.com/asnad68/VERQIVIA/actions/runs/51825277648).
- The Cloudflare Worker deployment passed its gated full test suite, container builds, live identity API/D1 checks and organization security-boundary checks: [deployment run #51825242883](https://github.com/asnad68/VERQIVIA/actions/runs/51825242883). The only newer main commit changes the regression test file, not Worker source, so the deployed Worker source matches current main. The provider-email smoke test and synthetic OTP QA invitation were skipped because the optional email-test configuration was unavailable; live inbox receipt is not confirmed.
- The scheduled health workflow checked the live Worker and synthetic profile successfully, and its recovery/incident-close job passed in the latest observed run: [run #51951677045](https://github.com/asnad68/VERQIVIA/actions/runs/51951677045). Other recent scheduled checks also passed. This is six-hourly monitoring, not 24/7 monitoring; the failure/incident-creation path has not yet been deliberately exercised.
- GitHub Pages deployment of the public website succeeded: [run #51825560422](https://github.com/asnad68/VERQIVIA/actions/runs/51825560422). The new investor and design-partner materials are repository documentation; they do not mean the live product is production-certified.
- These repository tests do not close operational or legal gates. No live D1 restore drill, successful Cloudflare config backup after the previous 403, independent penetration test, legal/privacy sign-off, branch-protection activation, OIDC/SSO setup, external custom-domain verification, real-organization pilot, or end-to-end production post-quantum migration has been completed.

**Release decision remains unchanged:** VERQIVIA is a controlled pilot / experimental verification infrastructure. Payment and wallet features remain disabled.
