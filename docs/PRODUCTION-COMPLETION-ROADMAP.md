# VERQIVIA — Production Completion Roadmap

**Last updated:** 29 December 2026  
**Status:** Open — production gates are not yet closed  
**Canonical tracker:** this document  
**Related documents:** [Repository roadmap](ROADMAP.md), [Release readiness](RELEASE-READINESS.md)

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
| P-01 | Live D1 backup and separate-database restore | **INCOMPLETE — live export and encrypted artifact verified; isolated import completed, but the prior remote-validation stage failed with Cloudflare error 7500. PR #68 now replaces remote PRAGMA checks with read-only SELECT comparisons; a fresh passing restore drill is still required.** | Successful re-run against a separate D1, schema/data reconciliation, confirmed cleanup, and documented RPO/RTO plus repeatable runbook |
| P-02 | Cloudflare configuration backup and recovery | **BLOCKED / UNVERIFIED** — the recorded run returns HTTP 403 specifically on the DNS-records endpoint; the likely missing permission is Zone-scoped `DNS Read`. Zone listing/details succeeded, but Worker-settings/routes scopes remain untested. | Least-privilege read access validated against each endpoint, successful encrypted configuration archive, secret re-provisioning inventory, and recovery drill |
| P-03 | Data-controller identity, privacy and retention/deletion policy | **INCOMPLETE — external/legal decisions required** | Named responsible legal entity/controller, privacy contact, data map, lawful-basis assessment, processor/subprocessor and location inventory, retention schedule, tested deletion and backup-expiry procedure |
| P-04 | Independent security assessment and penetration test | **NOT STARTED** | Independent scoped assessment, findings register, remediation evidence, retest and signed closure report |
| P-05 | Continuous monitoring, outage history and automated alerts | **PARTIALLY IMPLEMENTED — live Worker/profile check and recovery-close path verified; failure/incident-creation branch not yet simulated** — six-hour cadence is not 24/7 monitoring | Safely exercise incident creation/recovery, durable timestamped history, operational owner, escalation path and incident runbook |
| P-06 | Organization OIDC/SSO | **NOT CONFIGURED** | Registered OIDC client/issuer, strict Authorization Code + PKCE configuration, validated tokens and claims, organization mapping, tested role enforcement and session revocation |
| P-07 | Custom domain `verqivia.ir` | **NOT VERIFIED** | GitHub Pages custom-domain setting and DNS records checked, certificate issued, HTTPS enforced, canonical/redirect behavior verified from outside the deployment environment |
| P-08 | Voluntary real-organization pilot | **NOT RUN** | Written participant consent and scope, privacy/security gates met, human authority review, documented test results, participant feedback and approved case study wording |
| P-09 | Full primary-signature migration to post-quantum cryptography | **INCOMPLETE** — experimental ML-DSA profile is not the production path | Versioned and interoperable production proof suite using standardized ML-DSA, migration/compatibility plan, key lifecycle controls, end-to-end tests, independent review and accurately qualified public claims |

## Workstream details and acceptance criteria

### P-01 — Real D1 backup and restore to a separate D1 database

**Verified evidence as of 29 December 2026:** live D1 backup run [#52391760390](https://github.com/asnad68/VERQIVIA/actions/runs/52391760390) completed successfully, uploaded the encrypted V2 payload plus checksum and manifest, and passed authenticated decryption and local SQLite validation. The separate-D1 restore drill then completed the import into a temporary D1 but failed during remote verification with Cloudflare HTTP 400 / error code 7500; its report confirmed that the temporary database was deleted. The production database was not targeted for import or deletion. PR [#68](https://github.com/asnad68/VERQIVIA/pull/68) is now merged; it replaces remote PRAGMA checks with read-only SELECT-based schema and record comparisons and records the failing stage. This fix is not considered proven until the restore drill is re-run successfully.

**Remaining work:**
1. Re-run the isolated restore drill against successful backup run `52391760390` after the PR #68 fix; do not restore into production.
2. Confirm remote schema fingerprint, per-table and total row counts, both synthetic identities, the canonical proof record, and proof isolation for the research identity all match the local validation.
3. Confirm the exact temporary D1 created by the run is deleted and the report artifact shows `status: passed` and `cleanup: deleted`.
4. Record the backup timestamp, checksum, encryption-format version and actual restore duration. Do not declare RPO/RTO measured until they have been explicitly measured.
5. Document key custody, rotation, retention, expiry, and the authorized recovery operator; then repeat the drill to establish repeatability.

**Gate closes when:** a dated report links the encrypted backup artifact metadata (not its secret), the separate-D1 restore result, reconciliation checks, and an operator-readable runbook. Local tests alone do not close this gate.

### P-02 — Cloudflare configuration backup

**Current blocker is now localized:** run [#51653507134](https://github.com/asnad68/VERQIVIA/actions/runs/51653507134) returned HTTP 403 at the DNS-records request (`GET /zones/{zone_id}/dns_records`). The preceding zone-list and zone-details requests succeeded. Cloudflare's [official List DNS Records documentation](https://developers.cloudflare.com/api/dns/records/methods/list/) lists `DNS Read` and `DNS Write` as accepted permissions; the least-privilege choice is `DNS Read` at Zone scope for `verqivia.ir`, not `DNS Write`. The workflow uses the separate `CLOUDFLARE_BACKUP_API_TOKEN` secret; do not change the deployment token to solve this backup issue. The later Worker-settings and Worker-routes requests have not run yet, so their permissions are not yet proven. Cloudflare lists `Workers Scripts Read` under Account permissions and `Workers Routes Read` under Zone permissions in its [permission reference](https://developers.cloudflare.com/fundamentals/api/reference/permissions/). Add only the documented read scopes needed for the exact endpoints, then rerun the workflow and inspect the next result. No successful configuration artifact is yet evidenced.

**Remaining work:**
1. Identify each configuration surface that must be recoverable: Worker source/deployment metadata, bindings, D1 database identifiers and migration state, routes, Pages/custom-domain settings, environment-variable names, and relevant DNS records.
2. For every Cloudflare API endpoint actually used, confirm the required permission from current official Cloudflare documentation and grant only the minimum read access needed.
3. Re-run the export and record the exact endpoint and HTTP result for each component. Keep secrets out of the archive wherever possible.
4. Maintain a separate secret inventory containing secret *names*, purpose, owner, and re-provisioning instructions. Secret values must be re-created in the provider secret manager; they must not be exported into plaintext or committed to Git.
5. Encrypt configuration archives, control access, define retention, and test recovery into a non-production environment.

**Gate closes when:** a new end-to-end run produces a verified archive with no unresolved 403, and a documented recovery drill successfully reconstructs the non-secret configuration in a separate environment.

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
