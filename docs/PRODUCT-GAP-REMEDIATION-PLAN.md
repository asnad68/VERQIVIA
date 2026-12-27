# VERQIVIA Product Gap and Remediation Plan
**Last updated:** 27 December 2026 · **Status:** product strategy/backlog, not a production-readiness declaration.

## 1. Product decision
VERQIVIA will not rebuild global company registries, AML/sanctions screening, UBO research services, a digital wallet or a qualified trust-service ecosystem.

> **Product hypothesis:** a neutral, portable evidence layer for a specific business claim — showing what is asserted, by whom, from which source and method, within what scope, and whether the result remains current.

Use established registries, KYB providers, credential frameworks and wallets as evidence/transport sources when legal terms and technical rules permit.

## 2. Non-negotiable product rules
1. **Claim-level, not company-wide trust:** one verified claim must never make unrelated claims appear verified.
2. **Evidence provenance:** show source, publisher, observed/accessed time, collection time, reference, procedure and verifier where known.
3. **Integrity is not truth:** a hash/signature proves content integrity or key attribution, not factual accuracy.
4. **No hidden negative outcomes:** distinguish not found, source unavailable, inconclusive, mismatch, expired, disputed and revoked.
5. **Freshness needs rechecking:** a validity timestamp alone is not a live check. Show last successful refresh and freshness policy.
6. **Privacy by default:** keep private documents, personal/UBO details and internal review notes outside public profiles unless lawful, necessary and explicitly authorized.
7. **Interoperability over lock-in:** use open standards and provider adapters. Do not label the current experimental profile as W3C VC, OpenID, vLEI or EU Business Wallet compatible until conformance tests prove it.
8. **Auditable corrections:** corrections create new events and preserve history; do not silently overwrite prior decisions.
9. **Human accountability:** high-impact KYB, authority and procurement decisions remain subject to the relying organization's policy and review.
10. **No unsupported marketing:** automated tests are not certification, audit, customer validation or legal authority.

## 3. Current capabilities and gaps
| Capability | Repository position | Required action |
|---|---|---|
| Identity/claim/evidence/event graph | Implemented in v0.1 protocol and validators | Preserve compatibility; expand additive tests |
| Versioned procedure and event supersession | Implemented in core resolver | Add lifecycle edge-case/concurrency tests |
| Portable profile | 0.2-draft before this change; being extended to 0.3-draft | Keep schema, OpenAPI, examples and browser consumer synchronized |
| GLEIF LEI name-search adapter | Read-only Python adapter exists | Prove its live deployment path before adding UI or claiming production availability |
| Evidence source metadata | Basic references/timestamps exist | Add completeness diagnostics without equating metadata to authenticity |
| Browser evidence/procedure timeline | Implemented | Clarify provenance, freshness and dispute state |
| Domain-control workflow | Controlled organization workflow exists | Add renewal and active recheck only after safe design and live tests |
| Registry/KYB provider adapters | Design direction only | Implement only for selected licensed/official source and a buyer workflow |
| W3C VC/OpenID exchange | Planned, not conformant today | Add versioned standards adapter and interoperability test vectors |
| GLEIF vLEI | External ecosystem exists | Resolve/consume valid credentials; do not issue equivalent claims without qualification |
| Continuous change monitoring | Six-hour health checks exist; not continuous source monitoring | Add per-source refresh scheduling, failure semantics and event history |
| Dispute/correction workflow | Partial controlled pilot: organization-authenticated dispute intake, claim snapshots, append-only case events and admin review transitions | Add respondent access, notifications, withdrawal, independent review governance and a separately audited correction-publication path |
| Selective/private evidence sharing | Partially designed | Add resource-level access, expiring grants, audit trail and revocation before real confidential data |
| Organization SSO/recovery | External configuration/implementation remain open | Implement and test OIDC/passkeys with governance and tenant isolation |
| Independent security/privacy assessment | Not completed | Complete before consequential real data or production marketing |

## 4. Implemented in this change set — profile 0.3-draft
Each claim in the portable profile receives an evidence_provenance assessment:
- NO_EVIDENCE: no evidence is referenced.
- PROVENANCE_COMPLETE: every referenced evidence record has a source title, publisher and accessed timestamp.
- PROVENANCE_PARTIAL: one or more source-attribution fields are missing.
- UNRESOLVED: a referenced evidence record cannot be resolved.

The Verify Web claim card displays this assessment and missing fields. The profile schema and OpenAPI contract use the same structure.

**Limit:** this is a metadata-presence check. It does not authenticate a publisher, prove a source is authoritative, prove a page still exists, or establish that a claim is true. It must not be presented as a trust score.

## 5. Implemented in this change set — procedure-specific source freshness

Each current claim now exposes `evidence_freshness`, evaluated only against `evidence_freshness` rules in the exact registered procedure version. Procedures can set `max_age_seconds` by evidence type. No defaults have been added to the existing live procedures, so current records correctly show `UNASSESSED` until a policy owner sets and justifies a limit. Tests cover fresh, stale, missing, future and policy-unconfigured timestamps. A stale source requests a new verification, but it does not change the claim's result status.


## 6. Implemented in this change set — controlled claim-dispute pilot

The organization workspace can submit a dispute against a specific public identity claim, provide a reason, suggest replacement wording and attach public HTTPS references. A case stores the claim statement/status and identity revision that were visible when the report was filed. Additional material is appended as a new event.

The case API is tenant-scoped for organization users; administrative review endpoints require the existing server-side admin credential. The lifecycle distinguishes open, under review, needs information, correction required and not substantiated. Database triggers prevent updates and deletes to the dispute-event history. Worker readiness also checks that the new dispute tables exist.

**Important limits:** this is not yet a complete two-party appeal process. The reporting organization can see its own submitted cases; the subject organization does not yet have a respondent view or notification. There are no case-status emails or file uploads. The current review endpoints record an operator decision but do not independently establish legal authority or adjudicative correctness. A correction-required outcome does not modify the published claim or proof; publishing a correction still requires a separately authorized identity revision and immutable verification event. The status/withdrawal and notification parts of the wider lifecycle remain backlog items.


## 7. Prioritized remediation roadmap
### P0 — Evidence records that stand up to scrutiny
Build source reference, title, publisher, accessed and collected times; source method; extracted/matched fields; stable reason codes for missing/unavailable/mismatch/inconclusive. Add snapshot digest only when the captured object and retention/legal basis are defined.
Acceptance: missing attribution visible in API/profile/UI; invalid references fail; metadata never alters claim truth; Python/browser/schema/OpenAPI tests pass.

### P1 — Freshness and lifecycle control
Build source-specific refresh policies, last_checked_at/next_check_at, refresh outcomes, source-outage and stale states; create a new immutable verification event for each check; complete the two-party dispute/correction lifecycle, notifications and separately authorized correction publication. Expiry must not mean false and source outage must not mean not-found.
Acceptance: tests distinguish current/stale/expired/unavailable/disputed/revoked/superseded; refresh does not mutate prior evidence; customer can see why status changed.

### P1 — Standards and external identity adapters
1. GLEIF LEI resolution by LEI where possible, preserving source/time/status/relationships.
2. Versioned W3C Verifiable Credentials Data Model 2.0 mapping with explicit issuer/subject/validity/status semantics and interoperability tests.
3. OpenID4VP/OpenID4VCI only after issuer authorization and wallet exchange policy is approved.
4. Consume vLEI and EU Business Wallet credentials where available; do not clone their governance or wallet UI.
5. Add official national registry adapters chosen by the pilot jurisdiction.
6. Add a licensed KYB provider only when a pilot buyer needs it and cost, licensing, retention and redistribution rights are clear.
Acceptance: independent implementations exchange the same supported artifact; failures are explicit/fail-closed; verifier retains its own issuer/purpose policy.

### P1 — Organization and relationship claims
Model official domain, authorized distributor, brand licensee, reseller, authorized representative, parent/subsidiary and digital channel as distinct relationship types. Define required evidence/authority, allow counterparties to confirm/dispute/decline each claim, and require independent authority review before elevating a response to an official status.
Acceptance: tests reject out-of-scope evidence (e.g. domain control used as trademark/reseller proof); each official status has issuer/reviewer, scope, evidence, event and recheck policy; mailbox OTP alone never changes public status.

### P2 — Private evidence sharing and enterprise workflows
Private-by-default evidence objects; expiring/revocable claim-scoped grants; separate reviewer notes from public claim records; multi-tenant authorization/audit; export bundles preserving provenance/proof references.
Acceptance: tenant isolation; recipients see only explicitly shared items; access revocation is auditable; private personal/UBO data never enters public immutable logs.

### P2 — Developer experience and distribution
Versioned OpenAPI; minimal TypeScript/Python clients after contracts stabilize; signed/replay-protected/idempotent webhooks for status changes, refresh, disputes and revocations; SDK samples and sandbox data.
Acceptance: integrators complete a sandbox flow without screen scraping; webhooks are authenticated/retryable/idempotent; deprecations have migration guides and support windows.

### P2 — Reliability and governance
Separate-database backup/restore drills; source-outage/rate-limit tests; key rotation/revocation and historical proof validation; privacy, retention/deletion and incident response; independent security assessment and remediation retest.
Acceptance: non-production restore proves RPO/RTO; high/critical findings closed/retested; named controller/support contact published; product claims match evidence.

## 8. Prove the product is better
Run one bounded design-partner pilot against the customer's incumbent workflow. Measure median claim-verification time, repeated evidence requests avoided, source-attribution completeness, stale-claim detection/resolution, reviewer agreement, false-positive/negative rates on a human-adjudicated test set, integration effort/cost per resolved claim, and reuse across two independent relying systems.

Do not use vanity measures such as number of IDs or green badges; they can grow without delivering value or trust.

## 9. What VERQIVIA should not build
- A proprietary global registry competing with OpenCorporates or D&B.
- A parallel UBO/AML/sanctions bureau competing with KYB specialists.
- A new business wallet where EU/established credential wallets should be consumed.
- A legal-entity root of trust competing with LEI/vLEI governance.
- A universal reputation or AI trust score.
- A public evidence archive containing personal, confidential or licensed data.
- Payments/wallet authorization as a distraction from the first verifiable claim workflow.

## 10. Decision gate
Expand only when one buyer demonstrates in a controlled evaluation that the portable claim/evidence package reduces a real cost or operational risk compared with its incumbent process. If it cannot, change the scope rather than accumulate features.