# VERQIVIA — Production Completion Roadmap

**Last updated:** 25 December 2026  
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
| P-01 | Live D1 backup and separate-database restore | **INCOMPLETE** — helper and CI validation exist; no live D1 recovery drill is evidenced | Encrypted live export, successful restore to a separate D1 database, integrity/reconciliation report, documented RPO/RTO and repeatable runbook |
| P-02 | Cloudflare configuration backup and recovery | **BLOCKED / UNVERIFIED** — previous attempt returned HTTP 403 | Least-privilege access validated against the exact endpoints, successful encrypted configuration archive, secret re-provisioning inventory, and recovery drill |
| P-03 | Data-controller identity, privacy and retention/deletion policy | **INCOMPLETE — external/legal decisions required** | Named responsible legal entity/controller, privacy contact, data map, lawful-basis assessment, processor/subprocessor and location inventory, retention schedule, tested deletion and backup-expiry procedure |
| P-04 | Independent security assessment and penetration test | **NOT STARTED** | Independent scoped assessment, findings register, remediation evidence, retest and signed closure report |
| P-05 | Continuous monitoring, outage history and automated alerts | **INCOMPLETE** — current browser status check is not continuous monitoring | External scheduled probes, durable availability history, actionable alerts, incident runbook and tested alert delivery |
| P-06 | Organization OIDC/SSO | **NOT CONFIGURED** | Registered OIDC client/issuer, strict Authorization Code + PKCE configuration, validated tokens and claims, organization mapping, tested role enforcement and session revocation |
| P-07 | Custom domain `verqivia.ir` | **NOT VERIFIED** | GitHub Pages custom-domain setting and DNS records checked, certificate issued, HTTPS enforced, canonical/redirect behavior verified from outside the deployment environment |
| P-08 | Voluntary real-organization pilot | **NOT RUN** | Written participant consent and scope, privacy/security gates met, human authority review, documented test results, participant feedback and approved case study wording |
| P-09 | Full primary-signature migration to post-quantum cryptography | **INCOMPLETE** — experimental ML-DSA profile is not the production path | Versioned and interoperable production proof suite using standardized ML-DSA, migration/compatibility plan, key lifecycle controls, end-to-end tests, independent review and accurately qualified public claims |

## Workstream details and acceptance criteria

### P-01 — Real D1 backup and restore to a separate D1 database

**What is already present:** the repository contains a versioned AES-256-GCM backup helper, authenticated decryption, SQL restore validation, regression tests, and manually triggered backup workflows. The automated checks validate the backup format and a local SQLite import. They do not prove that the live Cloudflare D1 database can be exported and restored.

**Remaining work:**
1. Confirm the production D1 database binding and the exact database being backed up.
2. Run an encrypted export from the real D1 database using the approved Cloudflare access path.
3. Create or identify a separate recovery D1 database. Do not overwrite or point the restore command at production.
4. Restore the export into that recovery database and verify schema/migrations, SQLite integrity, foreign keys, expected records, identity-to-evidence/event/proof relationships, and record counts.
5. Record the backup timestamp, artifact checksum, encryption-format version, restore duration, recovery point objective (RPO), and recovery time objective (RTO).
6. Document key custody, rotation, retention, expiry, and who is authorized to perform recovery. Run a repeat drill.

**Gate closes when:** a dated report links the encrypted backup artifact metadata (not its secret), the separate-D1 restore result, reconciliation checks, and an operator-readable runbook. Local tests alone do not close this gate.

### P-02 — Cloudflare configuration backup

**Current blocker:** the previous configuration-backup attempt returned HTTP 403. The permission problem has not been diagnosed and a successful archive has not been verified. Do not guess token scopes or broaden permissions.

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

The current status page performs browser-side, point-in-time checks. It is not a monitoring service and does not provide durable uptime history.

**Remaining work:**
1. Establish scheduled external checks for the public website, Worker readiness, critical identity-read routes and a synthetic verification proof.
2. Store timestamped results and availability history independently of the service being monitored.
3. Add alert thresholds for downtime, elevated error rates, failed email delivery, unexpected latency, backup failure, D1 capacity/availability problems and certificate/domain expiry.
4. Route alerts to a monitored operational contact and test delivery, acknowledgement and escalation.
5. Publish a status-history view with clear incident start, recovery time, affected components and post-incident updates.
6. Define an incident runbook: triage, containment, communications, recovery, evidence preservation and postmortem.
7. Do not use artificial keepalive traffic as a substitute for monitoring.

**Gate closes when:** checks run on a schedule, history persists, alerts reach the responsible contact, and a simulated incident proves the alert and response path.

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
