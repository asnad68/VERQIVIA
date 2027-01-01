# VERQIVIA — Production Completion Roadmap

**Last updated:** 1 January 2027  
**Status:** Open — production gates are not yet closed  
**Canonical tracker:** this document  
**Related documents:** [Repository roadmap](ROADMAP.md), [Release readiness](RELEASE-READINESS.md), [Recovery Runbook](RECOVERY-RUNBOOK.md), [Secret Inventory](SECRET-INVENTORY.md), [Security Readiness Report](SECURITY-READINESS-REPORT.md)

This roadmap records the remaining work required to move VERQIVIA from a controlled technical pilot toward a dependable production service. It is deliberately evidence-driven: code existing in the repository, a successful CI run, or a successful static-site deployment does **not** by itself close an operational, legal, security, or production gate.

## Rules for closing a gate

A workstream may be marked **DONE — VERIFIED** only when its acceptance criteria have been met and the evidence is linked from the relevant runbook, test report, deployment record, or review report. A design document or a passing unit test is not a substitute for a live operational drill where a live drill is required.

- Do not run a restore against the production D1 database. Restore into a separate recovery database and prove it independently.
- Do not commit credentials, private keys, recovery phrases, API tokens, OTPs, or secret values. Never request that a user paste them into chat or an issue.
- Do not create paid infrastructure, incur usage charges, or change billing without explicit approval.
- Do not collect confidential or sensitive organization data while the privacy, retention, deletion, and security gates remain open.
- Keep payment, wallet, and financial transaction functionality disabled and outside this completion phase.
- Do not describe a DNS or mailbox challenge as proof of legal-entity status or representative authority.
- Do not describe the product as independently audited, production-ready, or post-quantum secure until the corresponding evidence exists.

## Current gate register

| ID | Workstream | Current status | Exit evidence |
|---|---|---|---|
| P-01 | Live D1 backup and separate-database restore | **RESTORE DRILL PASSED — run #52781391176 succeeded after PR #73.** The encrypted artifact checksum, authenticated decryption, local SQLite integrity/foreign-key checks, isolated import, schema fingerprint, 19 tables/32 rows/39 schema objects, canonical synthetic identities/proof, and temporary database deletion were verified. Long-term off-platform artifact retention and repeatable operational RPO/RTO evidence remain open. | Preserve encrypted backup outside GitHub retention, repeat on a later backup, document key custody/retention, and measure actual RPO/RTO |
| P-02 | Cloudflare configuration backup and recovery | **ENCRYPTED EXPORT AND INPUT VALIDATION PASSED; first isolated reconstruction attempt failed safely; retry pending. Full remote zone recovery remains open.** Configuration backup run #53041225664 created artifact #18361500772; validation run #53041252124 passed. Reconstruction run [#53130245644](https://github.com/asnad68/VERQIVIA/actions/runs/53130245644) failed at `wrangler d1 migrations apply` because the temporary config lived outside the repository and relative migration paths no longer resolved. Its sanitized report artifact #18397143420 records cleanup passed: temporary D1 deleted, temporary Worker not created, and production Worker/D1/DNS/routes unchanged. PR [#87](https://github.com/asnad68/VERQIVIA/pull/87) now fixes the relative-path issue and is merged to `main`; post-merge tests and security checks passed. A rerun is still required to prove remote reconstruction. The drill does not restore production DNS or routes. | Rerun the isolated drill from protected main, verify Worker readiness/CORS and deletion of both temporary resources, store the encrypted artifact off-platform before 31 March 2027, keep the passphrase separately, and document remaining provider-specific recovery steps |
| P-03 | Data-controller identity, privacy and retention/deletion policy | **INCOMPLETE — external/legal decisions required** | Named responsible legal entity/controller, privacy contact, data map, lawful-basis assessment, processor/subprocessor and location inventory, retention schedule, tested deletion and backup-expiry procedure |
| P-04 | Independent security assessment and penetration test | **NOT STARTED** | Independent scoped assessment, findings register, remediation evidence, retest and signed closure report |
| P-05 | Continuous monitoring, outage history and automated alerts | **PARTIALLY IMPLEMENTED —** six-hour readiness/profile check works; the synthetic-failure workflow is available but has not been exercised. The simulation fails before contacting the production Worker and should create a clearly labelled synthetic incident; a later successful health check should close it. | Run the synthetic failure once, record that incident creation succeeded, then run normal health verification and record automatic closure; name a second response/recovery operator and escalation path |
| P-06 | Organization OIDC/SSO | **NOT CONFIGURED** | Registered OIDC client/issuer, strict Authorization Code + PKCE configuration, validated tokens and claims, organization mapping, tested role enforcement and session revocation |
| P-07 | Custom domain `verqivia.ir` | **NOT VERIFIED** | GitHub Pages custom-domain setting and DNS records checked, certificate issued, HTTPS enforced, canonical/redirect behavior verified from outside the deployment environment |
| P-08 | Voluntary real-organization pilot | **NOT RUN — discovery plan and draft outreach prepared; no message sent and no partner agreed.** See [Design-Partner Outreach Plan](DESIGN-PARTNER-OUTREACH-PLAN.md). | Conduct discovery interviews first; written participant consent and scope, privacy/security gates, human authority review, documented test results, participant feedback and approved case-study wording are required before a real-data pilot |
| P-09 | Full primary-signature migration to post-quantum cryptography | **INCOMPLETE** — experimental ML-DSA profile is not the production path | Versioned and interoperable production proof suite using standardized ML-DSA, migration/compatibility plan, key lifecycle controls, end-to-end tests, independent review and accurately qualified public claims |
| P-10 | Repository governance and vulnerability response | **PARTIALLY IMPLEMENTED —** owner-verified legacy branch protection is active; PR, five required status checks, up-to-date branch and no-bypass requirements are enabled; force-push/deletion are blocked. Private vulnerability reporting, secret scanning/push protection, CodeQL and Dependabot features are enabled. Alert-path drill and independent assessment remain open. | Run the monitoring drill, verify Dependabot alert resolution, document incident ownership and obtain independent security review/retest |

## Workstream details and acceptance criteria

### P-01 — Real D1 backup and restore to a separate D1 database

**Verified evidence as of 30 December 2026:** the D1 backup artifact was checksum-verified, authenticated decryption and local SQLite integrity/foreign-key checks passed, and the isolated restore drill [#52781391176](https://github.com/asnad68/VERQIVIA/actions/runs/52781391176) completed successfully after PR [#73](https://github.com/asnad68/VERQIVIA/pull/73) was merged. The temporary D1 restore matched the schema fingerprint, 19 tables, 32 rows and 39 schema objects; canonical synthetic identity/proof checks passed and the temporary database was deleted. The production D1 was not used as the restore destination. See [Recovery Runbook](RECOVERY-RUNBOOK.md).

**Remaining work:**
1. Download a current successful encrypted D1 backup and store it outside GitHub Actions artifact retention; artifacts currently expire after 90 days.
2. Keep the decryption passphrase recoverable separately from the encrypted artifact; do not store secret values in the repository or backup manifest.
3. Repeat the restore drill against a later backup to establish repeatability.
4. Record actual backup/restore timestamps and durations before setting realistic recovery-point and recovery-time objectives (RPO/RTO).
5. Document the authorized recovery operator, retention, rotation and recovery-access procedure.

**Gate closes when:** an operator can retrieve an independently stored encrypted backup, recover the passphrase through a separate secure channel, pass the isolated restore drill, and follow the runbook. The D1 technical restore test is passed; long-term retention and operational recovery readiness remain open.

### P-02 — Cloudflare configuration backup

**First guarded reconstruction attempt — failed safely; path fix merged, rerun pending:** [run #53130245644](https://github.com/asnad68/VERQIVIA/actions/runs/53130245644) passed backup checksum/decryption/metadata validation and then failed because Wrangler resolved the migration directory relative to a generated config under `$RUNNER_TEMP`. The sanitized report artifact [#18397143420](https://github.com/asnad68/VERQIVIA/actions/runs/53130245644/artifacts/18397143420) records `cleanup_status: passed`, `database_cleanup_status: deleted`, `worker_cleanup_status: not_created_or_already_deleted`, and no production resource changes. PR [#87](https://github.com/asnad68/VERQIVIA/pull/87) moved the generated config beside the root `wrangler.toml` so checked-in relative paths resolve; it has been merged to `main`, and post-merge test and CodeQL workflows passed. The real Cloudflare drill must still be rerun before marking reconstruction validated. This is not a full DNS/zone restore. The Cloudflare account token necessarily performs temporary-resource operations, so any failed cleanup must be checked before considering the drill complete.

**Verified live export on 1 January 2027:** run [#53041225664](https://github.com/asnad68/VERQIVIA/actions/runs/53041225664) completed successfully using the dedicated read-only repository secret CLOUDFLARE_BACKUP_API_TOKEN. The workflow read zone, DNS records, active Worker deployment/version metadata and routes; encrypted the sanitized export; decrypted it and compared the result; checked SHA-256; and uploaded the artifact.

- GitHub artifact ID: 18361500772
- Artifact ZIP SHA-256: 1279d4c6b5d136b0127328f4fff7f7e1cd1fc9a3f79f44d80977c4d0060d6a6e
- Expires: 31 March 2027 (90-day GitHub Actions retention)
- Permissions used: account-scoped Workers Scripts Read; zone-scoped Zone Read, DNS Read, and Workers Routes Read for verqivia.ir. No write permissions were added.

**Recovery-input validation passed:** run [#53041252124](https://github.com/asnad68/VERQIVIA/actions/runs/53041252124) checked this exact artifact, verified checksum and manifest, authenticated-decrypted the content into an ephemeral runner directory, checked the allow-listed zone/DNS/Worker metadata and version references, uploaded only a sanitized count report and removed the plaintext working files.

- Validation report artifact ID: 18361216575; SHA-256 b58faddb3935582db2dd5ad52dc0c0924ad849b3729c7c4f76b4ae7f0f17bf9c
- Sanitized counts: 9 DNS records, 1 active Worker version, 11 bindings, 0 Worker routes.
- No Cloudflare write API was called; no live Worker, D1, DNS or route was changed.

The artifact contains sanitized zone/DNS metadata, active Worker deployment and version metadata, an allow-listed binding inventory, variable names and Worker routes. It excludes Worker source modules and secret values; it also omits Resend dashboard settings, GitHub repository settings, registrar account, Pages/custom-domain settings and provider secret values.

**This is not a full Cloudflare restore.** The validator proves the encrypted input is readable and the exported non-secret metadata is internally consistent; it does not recreate remote resources.

**Remaining work:**
1. Download artifact #18361500772 and store it in owner-controlled, access-restricted storage outside GitHub before 31 March 2027; verify its digest and keep the passphrase separately.
2. Perform a documented reconstruction drill only in a separate non-production environment using synthetic secrets and a reviewed token scoped only to that test environment. Never broaden CLOUDFLARE_BACKUP_API_TOKEN or change live DNS/Worker settings for the test.
3. Confirm how Worker source, Pages/custom-domain settings, Resend configuration, and provider secrets are independently restored or re-provisioned.
4. Define an operator-owned retention and expiry plan and record actual restore time/manual steps.

**Gate closes when:** an operator stores the artifact independently, verifies checksum/passphrase recovery, reconstructs the configuration in a separate environment, and documents the remaining provider-specific secret re-provisioning steps.

### P-10 — Repository governance and vulnerability response

The owner confirmed the following controls in repository settings on 1 January 2027:

- Private vulnerability reporting is enabled.
- Secret scanning and push protection are enabled; the owner saw no unresolved secret alerts.
- Dependency graph, Dependabot alerts, Dependabot security updates and malware alerts are enabled.
- CodeQL Advanced setup is enabled.
- The legacy protection rule on main requires Pull Requests, the five checks below, up-to-date branches and no bypass. Force pushes and branch deletion are not allowed by the rule. An approval count is not required for the current solo maintainer.

Required status checks: test, postgres, container, CodeQL (javascript-typescript) and CodeQL (python). These checks passed on the dnspython remediation PR #79; the post-merge container and dependency graph update also passed.

The repository is still not independently audited. The remaining work is to confirm the Dependabot dashboard has reevaluated the four dnspython alerts, exercise the synthetic monitoring incident/recovery path, assign a second response/recovery contact and obtain a scoped independent assessment with retest evidence.

**Gate closes when:** alert resolution is verified, incident ownership is documented, the simulated incident path is exercised, and independent security findings have documented remediation/retest evidence.

### P-03 — Legal controller, privacy, retention and deletion

This workstream requires an accountable legal entity and jurisdiction-specific advice; it cannot be completed by code changes alone.

**Remaining work:**
1. Name the legal entity that determines purposes and means of processing, and publish its full legal identity and a working privacy contact.
2. Map each field and event collected by the website, Worker, D1, email provider, logs, backups and support channels.
3. Document the purpose and applicable lawful basis for each processing activity, user notices, data-subject request handling, and any cross-border transfer or data-location arrangements.
4. Publish the actual provider/subprocessor inventory and the relevant processing locations. Do not infer a region from a default setting.
5. Set retention periods by data category, including OTP challenges, sessions, invitations, audit events, rate-limit records, support messages, logs and backups.
6. Implement and test deletion, correction/export where applicable, backup expiry, and legal-hold exceptions. Deletion must be consistent across live D1, derived stores, logs and scheduled backup expiry.
7. Keep the existing warning in the organization workspace and do not accept confidential or sensitive documents before the policy and controls are approved.

**Gate closes when:** the accountable entity has approved the policy, the public notice matches actual system behavior, and test evidence demonstrates the retention/deletion process end to end.

### P-04 — Independent security assessment and penetration test

**Remaining work:**
1. Freeze a test scope covering public pages, Worker/API routes, organization registration, OTP and sessions, role boundaries, D1 access, rate limiting, backup/restore, key management and CI/supply-chain controls.
2. Commission an independent reviewer who is not the author of the implementation. Use a written rules-of-engagement document and a safe test environment.
3. Review the threat model and map applicable controls to the repository's stated OWASP ASVS baseline. Check authentication, authorization, input validation, cryptography, session handling, logging, privacy and recovery.
4. Record findings with severity, exploitability, affected versions, owner and remediation target.
5. Fix findings, add regression tests, and have the reviewer retest material findings.

**Gate closes when:** the independent report and remediation/retest evidence are recorded. An internal checklist or Lighthouse score is not a penetration test or certification.

### P-05 — Monitoring, outage history and automated alerts

**Owner action still required:** in GitHub Actions, run [VERQIVIA Free Backend Health](../.github/workflows/free-backend-health.yml) with `simulate_failure=true`. This intentionally fails before making a production Worker request and should open a synthetic issue. Then run it with `simulate_failure=false` and confirm the successful check closes that issue. No workflow-dispatch API is available to the current automation connection, so this manual test has not been triggered by this change.

The status page performs browser-side, point-in-time checks. A repository workflow additionally checks the deployed Cloudflare Worker readiness route and synthetic profile every six hours. The live check and recovery/incident-close job succeeded in [run #51824510025](https://github.com/asnad68/VERQIVIA/actions/runs/51824510025). The failure/incident-creation branch has not yet been deliberately simulated. This is periodic monitoring, not 24/7 monitoring, and GitHub Actions history is not a full external uptime service.

**Remaining work:**
1. Complete a successful scheduled or manual run against the actual deployed Worker.
2. Exercise an intentionally failing test target in a safe branch/test workflow (not by taking down production) and prove the alert-issue creation path works; then prove recovery closes the issue.
3. Preserve timestamped check results and incident start/recovery history in a durable, accessible status history.
4. Decide and publish an operational owner/contact and escalation path; test alert acknowledgement and delivery.
5. Extend coverage to email delivery, key/read-route anomalies, backup failures, D1 capacity/availability, latency and certificate/domain expiry as appropriate.
6. Define an incident runbook: triage, containment, communications, recovery, evidence preservation and postmortem.
7. Do not use artificial keepalive traffic as a substitute for monitoring.

**Gate closes when:** successful real checks, tested alert/recovery automation, durable history, a named response owner and an exercised incident runbook are evidenced.

### P-06 — OIDC/SSO for organizations

The existing organization workspace uses DNS TXT and same-domain email OTP with short-lived memory-only sessions. The separate portal OIDC configuration is currently blank. The current mechanism is not enterprise SSO.

**Remaining work:**
1. Select the identity-provider integration and supported organizational account model; document the decision before configuring production.
2. Register the OIDC client and exact redirect/logout URIs with the chosen provider.
3. Implement Authorization Code flow with PKCE, state and nonce validation, issuer/audience/signature/expiry checks, and strict algorithm allow-lists.
4. Map a verified subject to a specific organization membership; do not treat an email domain alone as legal authority.
5. Enforce existing organization roles server-side and test cross-tenant isolation, invitation acceptance, account linking, session expiry/revocation and key rotation.
6. Keep email OTP as a documented fallback only if the threat model supports it.

**Gate closes when:** the production provider is configured, negative tests reject malformed/replayed/wrong-issuer tokens, and organization authorization is verified end to end.

### P-07 — Verify the custom domain `verqivia.ir`

A successful GitHub Pages deployment at the default `github.io` address does not prove that the custom domain works.

**Remaining work:**
1. Inspect the repository's GitHub Pages settings and authoritative DNS zone before changing records.
2. Confirm the required apex and/or `www` records against the current GitHub Pages instructions; do not replace unrelated MX, mail-sender, or other existing records.
3. Verify the custom domain is configured in the Pages project and that the ownership challenge, if required, is complete.
4. Confirm certificate issuance, HTTPS enforcement, apex/`www` redirect behavior, canonical URLs, sitemap and robots behavior.
5. Test from an external network and record DNS resolution, TLS certificate chain, redirect chain and page smoke-test results.

**Gate closes when:** both intended public hostnames resolve as designed, HTTPS is valid, redirects/canonical URLs are consistent, and a dated external smoke-test report is attached. No DNS change should be made until the existing zone is inspected.

### P-08 — Controlled pilot with one real organization

**Discovery material prepared:** [Design-Partner Outreach Plan](DESIGN-PARTNER-OUTREACH-PLAN.md) contains a ranked, non-endorsement outreach approach for BME, Unite and Onventis, drafts, a 20-minute interview structure and measurable pilot criteria. No outreach has been sent. The next external step should seek workflow feedback, not request confidential data or claim an existing partnership.

The current SpaceX example is public-source research and the NTH-000001 record is synthetic. Neither is a real pilot or an endorsement by a third party.

**Prerequisites:** close P-01 through P-07, or document an explicitly approved and narrow exception that does not expose real personal/confidential data. The cryptographic status and any remaining P-09 limitation must be disclosed to the participant.

**Remaining work:**
1. Select one willing organization and obtain written consent for the exact pilot scope, roles, data, duration and publication permissions.
2. Use a sandbox or tightly limited pilot environment, synthetic/minimal data, and a named contact at the organization.
3. Independently review legal-entity status and the representative's authority; a domain or mailbox challenge is only a channel-control signal.
4. Test onboarding, organization ownership, claims, evidence submission, claim-by-claim decisions, revision history, expiry, revocation, key rotation, account recovery and support/incident handling.
5. Record failures, participant feedback, accessibility/usability issues and remediation.
6. Obtain explicit written permission before naming the participant, using its logo, publishing a case study, or describing any claim as company-confirmed.

**Gate closes when:** the pilot report is approved by both sides, scope limits and unresolved issues are documented, and all public statements are authorized and accurate.

### P-09 — Full post-quantum migration of the primary proof-signature path

**Current state:** Ed25519 remains the primary production proof profile. An experimental ML-DSA implementation exists, but it is not the complete production signer/verifier path and must not be described as making VERQIVIA post-quantum secure.

**Remaining work:**
1. Inventory every signature and trust boundary: proof creation, issuer/key registry, API verification, browser verifier, SDKs/consumers, key discovery, rotation, revocation and historical proof validation.
2. Define a versioned, algorithm-agile proof envelope. Select a standardized ML-DSA parameter set and validated implementation; document key identifiers, encoding, domain separation, canonical signing input and algorithm downgrade protections.
3. Define a staged migration and interoperability policy for existing Ed25519 proofs. During transition, use a clearly specified hybrid or dual-proof strategy where appropriate; do not silently reinterpret old signatures or break verifiability.
4. Implement production-grade ML-DSA signing and verification in every required execution path, including the public API and browser Verify Web, with test vectors and cross-implementation interoperability tests.
5. Measure signature/key sizes, latency, memory, bandwidth and browser compatibility. Define key generation, secure custody, backup, rotation, revocation and incident recovery.
6. Perform independent cryptographic design and implementation review before making a security claim.
7. Migrate issuer keys and new proofs under a documented cutover plan; preserve historical proof validation and make the algorithm used visible to verifiers.

**Gate closes when:** the production proof lifecycle uses the approved standardized post-quantum suite end to end, independent review is complete, interoperability and negative tests pass, legacy proof behavior is documented, and public claims are carefully scoped. An experimental library or unit test alone does not close this gate.

## Recommended execution order

1. **Recoverability first:** P-01 and P-02. Prove that data and configuration can be recovered before expanding production functionality.
2. **Privacy/legal foundation:** P-03. Do not onboard organizations or collect consequential data without accountable governance.
3. **Operational visibility and independent review:** P-05 and P-04. Establish monitoring and have an independent assessor challenge the controls.
4. **Organization authentication and public endpoint:** P-06 and P-07. Complete the enterprise sign-in and custom-domain path with tenant isolation and external verification.
5. **Cryptographic transition:** execute P-09 as a dedicated compatibility project; do not market the service as post-quantum until its end-to-end gate closes.
6. **Real pilot:** P-08 only after safeguards are in place and the participant gives informed, written consent.

Some design work can proceed in parallel, but production data collection and broad launch remain gated by the dependencies above.

## Definition of production completion

VERQIVIA may be described as having passed its production-completion gates only when all nine workstreams have verified evidence, no critical/high security findings remain open, recovery and alert drills succeed, privacy and legal accountability are published, organization authentication and the custom domain are verified, the pilot is completed with permission, and the post-quantum proof path has passed its independent review.

Until then, the accurate description remains **controlled pilot / experimental verification infrastructure**. The project must prefer a truthful limitation over an impressive but unsupported trust claim.


## Second-audit engineering changes — 25 December 2026

The following implementation work supplements P-01 through P-09; it does not close the external gates automatically.

- [x] Make the reusable full test workflow a required dependency of GitHub Pages and Cloudflare Worker deployment workflows.
- [x] Add an aggregate per-IP budget for public organization mutation routes in addition to subject/domain/mailbox limits.
- [x] Add bounded cleanup for expired organization OTP challenges, old sessions, old rate-limit rows, expired invitations, and stale incomplete registrations. These are provisional technical lifetimes and must be reconciled with the eventual approved legal retention policy.
- [x] Couple selected organization membership/session/invitation changes to audit records through D1 batch writes; couple company-review OTP and response state changes to their corresponding event writes.
- [x] Add regression coverage for invitation URL path preservation, global public registration throttling, synthetic profile health checks, and OTP state rollback when an audit insert fails.
- [x] Add Dependabot update proposals for GitHub Actions, Python, npm and Docker; add CodeQL workflows for JavaScript/TypeScript and Python; add CI parsing for all workflow YAML files.
- [x] Add a documented manual branch-protection setup guide.
- [x] Verify the latest full test suite, CodeQL runs, and gated Cloudflare Worker deployment: [tests #51825277678](https://github.com/asnad68/VERQIVIA/actions/runs/51825277678), [CodeQL #51825277648](https://github.com/asnad68/VERQIVIA/actions/runs/51825277648), and [Worker deployment #51825242883](https://github.com/asnad68/VERQIVIA/actions/runs/51825242883). The latest main commit after the deployed Worker SHA changes tests only.
- [ ] Enable and verify actual branch protection for main in GitHub Settings; the repository guide does not enable it.
- [x] Verify the scheduled Worker health workflow and recovery/incident-close path: [run #51824510025](https://github.com/asnad68/VERQIVIA/actions/runs/51824510025). The failure/incident-creation branch remains untested.
- [ ] Complete external/legal gates listed in P-01, P-02, P-03, P-04, P-06, P-07, P-08 and P-09.



## Product-differentiation work — 27 December 2026

The [competitive review](./COMPETITIVE-REVIEW-2026-12-27.md) and [product gap plan](./PRODUCT-GAP-REMEDIATION-PLAN.md) are maintained separately from production gates. Portable Verification Profile advances to 0.3-draft with per-claim source-attribution metadata completeness. This is a presentation/traceability aid only; it does not authenticate sources or claims.

This product work does **not** close P-01 through P-09 and does not change restrictions on real confidential data, paid infrastructure, payments or wallets.
