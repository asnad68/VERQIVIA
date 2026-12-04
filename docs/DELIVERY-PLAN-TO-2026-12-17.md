# VERQIVIA Delivery Plan — 3 to 17 December 2026

Owner: Mehdi Haddadi (founder and originator of the product idea). Program coordination: AI assistant. Human technical review is still required.

## Truthful target
Target a **controlled pilot candidate**, not universal production readiness. A globally relied-on verification network cannot responsibly be completed in two weeks without independent security review, real customer validation, production operations, legal/privacy review, and reliable governance.

## Existing work to preserve
API and OpenAPI contract; portable profile schemas; Verify and Portal static site; PostgreSQL adapter/migrations; cryptographic proof primitives; expiry/revocation behaviour and tests; CI for unit, PostgreSQL and container build checks; deployment/security/pilot documentation. The latest merged event-supersession test change passed unit, PostgreSQL integration, and container-build checks at PR level before merge; the main-branch push workflow repeats checks against the exact merge commit.

## Non-negotiable blockers
The latest infrastructure status recorded on 3 Dec says the connected Render workspace had no API service or PostgreSQL instance and Portal API/OIDC was not live; that external state was not rechecked during this repository-only update. The `main` branch also currently has no branch-protection rule enforcing CI checks. Independent security review, production monitoring, backup/restore drill, privacy/legal review, signing-key governance and real buyer/pilot evidence remain undocumented or incomplete. Do not claim production status or turn on public registration, payments or wallet/crypto functionality.

## Delivery sequence
1. **3–5 Dec:** freeze scope; verify repository/CI state; create the decision log and delivery checklist; remove ambiguity around the one pilot workflow.
2. **6–8 Dec:** run/inspect the test suite and deployment preflight; fix only evidence-backed high-priority defects; document reproducible local/demo steps; configure main-branch protection to require the relevant CI checks before merge; complete the first cryptographic dependency inventory and versioned proof-format migration design; do not rush a PQC implementation without vectors and review; no unrelated feature creep.
3. **9–11 Dec:** perform a security/authorization/expiry/revocation threat review; recruit an independent senior engineer; prepare a synthetic-data end-to-end demo and checklist.
4. **12–14 Dec:** hold initial customer discovery, test the use case, compare current alternatives, and record actual evidence. Never fabricate interviews or customer commitments.
5. **15–17 Dec:** review test evidence and external feedback; close only verified blockers; prepare release-candidate notes and a handover package. If critical security, deployment, or buyer evidence is missing, label it a controlled prototype and state blockers.

## Definition of done for the two-week target
- One narrow workflow and explicit non-goals;
- tests/build checks passing on the exact candidate commit;
- required CI checks enforced by a main-branch protection rule;
- cryptographic dependency inventory and versioned PQC proof-migration design documented, with implementation status clearly disclosed;
- documented demo that another engineer can reproduce;
- no secrets in repository; security gaps labelled and triaged;
- independent technical assessment requested or completed;
- real customer-discovery evidence logged, if obtained;
- founder-origin and IP/dependency inventory prepared;
- release notes distinguish working code from unavailable live infrastructure.

The plan does not guarantee all gates can be completed by 17 Dec. Production deployment, live customer data, paid infrastructure, or legal transfer must not be forced merely to meet a date.