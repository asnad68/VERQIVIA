# VERQIVIA identity API on Cloudflare D1

**Status checked:** 23 December 2026  
**Purpose:** serve the same identity, claim, evidence, verification-history and proof model to Verify Web and machine clients, using the existing Cloudflare Worker and D1 database. This is a controlled pilot API, not a general public registration service.

## Deployment

- Worker: `https://verqivia-company-review.asnad-jajarm.workers.dev`
- D1 database: `verqivia-company-review-db`
- Public website: `https://verqivia.ir`
- Verify Web uses the Worker as `NOTHING_API_BASE` in `site/config.js`.
- The Worker continues to serve the separate company-review/status routes.

Migration `0002_identity_api.sql` creates the identity persistence tables. The Worker deployment workflow applies migrations and runs `scripts/seed-cloudflare-identity.mjs`, which imports the checked-in demo records into D1. The seed is idempotent and uses the existing server-side admin secret; no API key or bearer token is placed in browser code.

## Public read routes

All read routes return JSON with a `data` object and metadata where relevant. Browser calls from `https://verqivia.ir` are covered by the Worker CORS allow-list.

| Route | Purpose |
| --- | --- |
| `GET /v1/identity/{NTH-ID}` | Identity, claims, current claim event, revocation state, metadata and proof references |
| `GET /v1/identity/{NTH-ID}/verification-events` | Append-only verification event history |
| `GET /v1/identity/{NTH-ID}/profile` | Portable Verification Profile 0.2-draft |
| `GET /v1/evidence/{EVD-ID}` | Evidence record and provenance |
| `GET /v1/procedures/{procedure-id}/{version}` | Exact published procedure version |
| `GET /v1/proofs/{CRD-ID}` | Proof envelope and current verification result |
| `GET /readyz` | Worker and D1 readiness |

The public GET routes are read-only. Unknown identifiers return a not-found response; a database failure does not fall back to a fake verified record.

## Controlled write route

`POST /v1/admin/identity/bundle` accepts a bundle containing:

- `identity` — one `NTH-XXXXXX` record with individually scoped claims;
- `evidence[]` — immutable `EVD-XXXXXX` evidence records;
- `verification_events[]` — immutable `VER-XXXXXX` events linked to the identity and its claims;
- `procedures[]` — versioned procedures with explicit permitted outcomes;
- `proofs[]` and `issuer_registry` — optional cryptographic envelopes and their trusted public-key registry;
- `record_metadata` and `profile_metadata` — public classification and portable-profile metadata.

This route requires the existing administrator bearer token. The token must remain in server-side GitHub/Cloudflare secrets and must never be embedded in the public site, included in a commit, or shared in chat.

New identities start at revision 1. Changing an existing identity requires its exact `expected_revision`; a stale or missing revision is rejected. Existing evidence, event, procedure-version and proof identifiers cannot be overwritten with different content. Identity create/update actions are recorded in `verqivia_identity_audit`.

## D1 persistence model

- `verqivia_identities` — canonical identity JSON, public metadata, revision and timestamps.
- `verqivia_identity_audit` — create/update audit events and canonical identity hashes.
- `verqivia_evidence` — immutable evidence records.
- `verqivia_procedures` — immutable procedure versions.
- `verqivia_verification_events` — verification history linked to identity IDs.
- `verqivia_proofs` — immutable Ed25519 proof envelopes linked to identities.
- `verqivia_issuer_registry` — trusted public issuer/key registry.

The seed currently places two public demo records in D1:
- `NTH-000001` — the signed synthetic VERQIVIA fixture, with one evidence item, one verification event and its own Ed25519 proof.
- `NTH-000002` — the SpaceX public-source research record, with three evidence items and three source-review events. It has no SpaceX-issued proof and its metadata explicitly says that it is not company-approved or endorsed.

The SpaceX record must never inherit the synthetic proof belonging to `NTH-000001`.

## Verification boundaries

- A valid Ed25519 proof demonstrates that the registered key signed the hash of the exact identity object. It does not prove that an external business claim is true or that the issuer has legal authority.
- A public-source record is not a company confirmation.
- A mailbox one-time code demonstrates access to that mailbox only; it does not prove legal identity or authority to represent a company.
- A claim can be source-verified only within its explicit scope, evidence and freshness window.
- Public company-review invitations remain disabled unless a separate policy/security release explicitly enables them.
- Public identity registration, organization OIDC authentication, and self-service company editing are not enabled by this admin-ingest route.

## Deployment and smoke validation

The Worker workflow:
1. applies all D1 migrations;
2. deploys the Worker;
3. verifies readiness and canonical-domain CORS;
4. verifies administrator access without printing credentials;
5. seeds the canonical demo records;
6. runs the live identity API checks for identity, events, evidence, procedure, profile, proof verification and the SpaceX no-proof boundary;
7. keeps email tests and synthetic OTP invitations skipped unless explicitly selected.

Do not enable public company invitations merely because the identity read API is live. Before any real organization data is collected, add a separate authenticated organization write flow, actor/tenant isolation, rate limits, privacy and retention controls, backup/restore verification, monitoring, and independent security review.
