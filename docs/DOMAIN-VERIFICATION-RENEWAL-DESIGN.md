# Domain Verification Renewal — Design Gate

## Status

**Design only; not implemented.** The current system records a finite validity window for domain-control evidence and reports expiry. It does not automatically re-check DNS or renew the claim. This document defines the minimum safe design before implementation begins.

## Problem

A recorded DNS challenge proves control of a domain at a particular observation time. It does not prove that the same party still controls the domain today. A renewal must create new evidence and a new verification event; it must never edit history or make an expired event look current.

The official organization path also binds an authenticated principal to the organization. DNS-only renewal would refresh only domain control and must not silently re-assert that the same person is still authorized to act for the organization.

## Required renewal flow

1. **Start from an existing identity and claim.** Resolve the identity by its canonical ID. Require that the target claim is a domain-control claim from a supported verification procedure. Reject missing, revoked, superseded, or ambiguous targets.
2. **Issue a fresh one-time challenge.** Bind the challenge to the identity ID, normalized domain, claim/evidence being renewed, intended verification procedure, and expiry. Store only a cryptographic digest of any bearer challenge token. Do not reuse registration challenges.
3. **Re-authenticate the organization principal.** Require the configured supported principal-authentication flow (currently the approved Google Workspace OIDC or SIWE flow). Validate token/signature, issuer/origin, audience/chain, nonce, timestamps, and one-time use according to the provider-specific policy.
4. **Re-check domain control.** Query the exact expected DNS TXT name and token. Capture the UTC observation timestamp after the lookup succeeds, then validate the challenge expiry again at that timestamp. Do not infer success from a cached earlier result or a browser assertion.
5. **Re-evaluate authorization scope.** Confirm the authenticated principal still satisfies the configured domain binding policy. If the legal entity/brand relationship needs authoritative-source or manual review, stop and require that review; domain control alone is not enough.
6. **Append, never rewrite.** In one atomic store transaction, append a new domain-control Evidence record and Verification Event, and link the event to the prior event using the repository's existing supersession convention. Preserve the old claim/event and its original timestamps.
7. **Return a narrow result.** Return the renewed claim/event IDs, scope, observation time, validity interval, and current derived validity state. Do not return secrets, raw tokens, ID tokens, SIWE messages containing sensitive nonce material, or database internals.

## Security and integrity invariants

- Expiry is exclusive: at now greater than or equal to valid_until, the old validity window is expired.
- A challenge is bound to one identity, normalized domain, target claim, procedure, and authorization attempt.
- A challenge can be consumed at most once; replay returns a conflict or equivalent safe rejection.
- A challenge that expires while DNS is being queried is rejected.
- Authentication is not authorization. A valid login cannot override failed domain control or failed brand/domain binding.
- A DNS success cannot renew legal-entity, trademark, distributor, or other unrelated claims.
- Failure must not mutate the identity, prior evidence, prior verification events, or validity timestamps.
- Writes must be idempotent where a request idempotency key is supported; reuse of the same key with a different payload must be rejected.
- API and portable-profile responses containing time-bounded claims retain the existing Cache-Control: no-store protection.
- Rate limits, request-size limits, strict JSON parsing, audit logging without credentials, and generic external error messages must remain in force.
- No payment, public issuance, or wallet feature is implicitly enabled by this flow.

## API shape to evaluate (not a committed contract)

A future implementation may use a two-step challenge/verify interface, for example:

- POST /v1/identities/{id}/domain-renewal-challenge
- POST /v1/identities/{id}/domain-renewal-verify

The exact paths and payloads must follow the existing API conventions after implementation review. The challenge endpoint must not extend validity. Only the successful, fully authorized verification transaction may append a new event.

## Minimum automated acceptance tests

1. A successful renewal creates a new evidence record and event, with a timestamp captured from the successful DNS observation.
2. The old event remains byte-for-byte unchanged and is linked through explicit supersession metadata.
3. Failed DNS, missing TXT, wrong token, expired challenge, and challenge expiry during lookup do not mutate the identity.
4. A replayed challenge cannot produce a second renewal.
5. A challenge bound to identity A cannot renew identity B, even when both use the same domain.
6. A challenge bound to one normalized domain cannot be used for a different domain or target claim.
7. Valid authentication with failed domain control is rejected.
8. Successful DNS control with failed brand/domain authorization is rejected or routed to review; it does not mark the brand official.
9. Authentication expiry, invalid issuer/audience/nonce/signature, and wrong SIWE origin/chain are rejected.
10. Concurrent renewal requests cannot both consume the same challenge or create duplicate active renewal events.
11. A renewal cannot clear revocation or restore an unrelated revoked claim.
12. The API and portable profile show the new claim's bounded validity while retaining the historical event and no-store behavior.
13. Database transaction failure rolls back the entire renewal bundle.
14. Rate-limit and malformed/duplicate JSON tests cover both renewal endpoints.

## Rollout gates

1. Implement only after reviewing the current event-supersession model and store transaction guarantees.
2. Add unit and PostgreSQL integration tests before enabling the endpoint.
3. Run a synthetic local end-to-end DNS test with a controlled test zone; never test against a real third-party domain without authorization.
4. Deploy behind a disabled-by-default feature flag.
5. Pass the live API smoke tests and cross-actor isolation tests before any controlled external pilot.
6. Keep the feature disabled until an independent engineer reviews the principal-reauthentication and authorization binding logic.

## Explicit non-goals

This flow does not certify legal company existence, trademark ownership, beneficial ownership, financial reliability, or the authority of every employee. It renews only the specific claim supported by the evidence and procedure recorded in the event.
