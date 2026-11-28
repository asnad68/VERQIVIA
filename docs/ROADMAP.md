# VERQIVIA Roadmap

## Phase 0 — Concept
- [x] Define the core concept
- [x] Define identity and claim terminology
- [x] Establish legal/disclaimer boundaries

## Phase 0.5 — Branding / IP Gate
- [ ] Conduct professional trademark/name clearance for `VERQIVIA`
- [ ] Define intended goods/services and Nice classes
- [ ] Check priority/clearance in intended launch jurisdictions
- [ ] Decide whether the exact `VERQIVIA` mark is commercially usable before filing or paid brand expansion

## Phase 1 — Identity Schema
- [x] Define `NTH-XXXXXX` identifier format
- [x] Define subject types
- [x] Define claim statuses
- [x] Define revocation structure
- [x] Add schema contract/parity test foundation

## Phase 2 — Verification Engine
- [x] Implement deterministic identity validation
- [x] Define evidence record schema
- [x] Define verification event schema
- [x] Implement evidence validation
- [x] Implement verification event validation
- [x] Add deterministic evidence/event fixtures and tests
- [x] Define evidence lifecycle and integrity boundaries
- [x] Define verification event scope and supersession
- [x] Add schema-validation parity tests against JSON Schema
- [x] Implement claim/evidence/verification relationship resolution
- [x] Implement versioned verification procedure registry
- [x] Enforce procedure result allow-lists
- [x] Enforce procedure lifecycle windows
- [x] Enforce linear, acyclic supersession in v0.1
- [x] Evaluate explicit claim validity windows with UTC-safe expiry semantics
- [x] Give newly verified organization-domain claims a configurable finite validity period

## Phase 3 — Verify Web
- [x] Build public identity lookup page
- [x] Build claim/evidence display
- [x] Build verification-event timeline
- [x] Build procedure reference display
- [x] Build revocation display
- [x] Add human-readable VERQIVIA Mark
- [x] Add CSP baseline to static verifier
- [ ] Deploy static verifier with production TLS/CDN

## Phase 4 — API
- [x] Define resource model from resolved protocol graph
- [x] Define API error model
- [x] Define content types and versioning
- [x] Define cache and freshness semantics
- [x] Define rate limiting and abuse-control baseline
- [x] Write deployment-neutral OpenAPI contract
- [x] Implement reference read-only API server
- [x] Implement `GET /v1/identity/{nothing_id}`
- [x] Implement claim/evidence/event/procedure resources
- [x] Add end-to-end HTTP tests
- [x] Define production deployment architecture
- [x] Define production persistence and governance boundary
- [x] Implement storage port and durable SQLite reference backend
- [x] Production PostgreSQL adapter and migration system
- [x] Production JWT authentication and scope authorization
- [x] Serializable transaction/retry and concurrency hardening
- [x] Production deployment boundary: OCI image, hardened Kubernetes baseline, secret contract, migration/runtime role separation, health/readiness, backup/restore runbook, observability requirements, and fail-closed single-tenant boundary
- [x] Cryptographic proof layer: SHA-256 resource binding, Ed25519 proof envelope, issuer/key registry, durable persistence, public API verification and interoperability tests
- [x] Repository release preflight and public-demo parity checks
- [x] Final repository readiness and external launch-gate document

- [x] Define separate authenticated write-ingestion boundary
- [x] Require bearer authentication and idempotency for writes
- [x] Implement atomic Identity + Evidence + Verification Event ingestion
- [x] Persist idempotency records with immutable audit linkage
- [x] Define production managed authentication / authorization boundary
- [ ] Register and configure production managed authentication provider


## Phase 5 — Pilot
- [x] Create a controlled synthetic pilot dataset
- [ ] Test business identity onboarding
- [ ] Test authorization relationships
- [ ] Test evidence collection workflows
- [ ] Test verification lifecycle
- [ ] Test procedure lifecycle changes
- [ ] Test revocation and supersession workflows
- [ ] Integrate a live domain-control check and issue refresh events when verification is renewed

## Phase 6 — Network
- [x] Define interoperability boundaries
- [x] Research W3C Verifiable Credentials
- [x] Research OpenID for Verifiable Credentials
- [x] Research LEI/GLEIF relationships
- [x] Research BIMI and domain signals

## Phase 7 — Commercial Infrastructure
- [x] Define service tiers
- [x] Define initial cryptocurrency billing/entitlement data model
- [x] Define payment routing and duplicate-payment invariants
- [x] Implement receive-only chain observation adapters
- [x] Implement PostgreSQL payment allocation and entitlement activation boundary
- [x] Implement entitlement access enforcement boundary
- [x] Harden PostgreSQL runtime update privileges and checkpoint invariants
- [x] Bind billing idempotency to the complete authenticated request
- [x] Implement authenticated customer billing API boundary
- [x] Implement XRPL checkpointed payment worker
- [x] Implement authenticated billing price catalog/invoice/entitlement reads
- [x] Implement audited manual payment reconciliation path
- [x] Implement scheduled invoice-expiration maintenance
- [x] Define payment reconciliation/audit requirements
- [ ] Define governance
- [ ] Define operational security requirements
- [ ] Managed authentication/identity-provider production registration
- [ ] Production infrastructure deployment and secret injection
- [ ] Production backup/restore drill
- [ ] Conduct legal/compliance review before launch

Roadmap status: experimental and subject to change.

Portable verification exchange profile: implemented as an additive draft layer; production integration remains a deployment gate.
