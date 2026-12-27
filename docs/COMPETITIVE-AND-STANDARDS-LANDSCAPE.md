# VERQIVIA Competitive and Standards Landscape

**Date checked:** 27 December 2026  
**Purpose:** avoid rebuilding a solved problem and define a defensible, standards-aware product wedge.

## Observed landscape

### GLEIF / LEI / vLEI
GLEIF describes LEI as a unique global legal-entity identifier backed by authoritative reference data. Its vLEI ecosystem enables cryptographic verification of an entity and the identity/role of people acting for it, under a defined governance and issuer framework.
Official sources:
- https://www.gleif.org/en/organizational-identity/lei-vlei/the-legal-entity-identifier-lei
- https://www.gleif.org/en/organizational-identity/lei-vlei/the-verifiable-lei-vlei

**Implication:** VERQIVIA should not claim to replace LEI/vLEI or act as a global legal-entity root of trust. Test whether it can reference those identifiers and add useful evidence/relationships outside their scope.

### Topograph
Topograph describes its product as global business identity/company data infrastructure for customer and counterparty verification, including data from official registries and AML/KYB workflows.
Source: https://careers.topograph.co/

**Implication:** “we verify business identity” is not differentiated enough. VERQIVIA needs a clearly narrower, demonstrably complementary workflow.

### OpenID Foundation / AuthZEN
The OpenID Foundation's AuthZEN work is focused on interoperable authorization APIs and policy decision interactions, with activity around agent-era authorization.
Sources:
- https://openid.net/wg/authzen/
- https://openid.net/openid-foundation-advances-authorization-for-the-agent-era-with-new-authzen-working-group-drafts/

**Implication:** do not confuse identity verification with permission to act. If VERQIVIA ever provides relationship/authority claims, integration with established identity and authorization standards should be explored rather than inventing a parallel authorization stack.

## Candidate product differentiation — unvalidated

VERQIVIA could test whether buyers need a portable, machine-readable record for a bounded set of claims about:
- official domains and selected digital touchpoints;
- declared distributor, reseller, or business-partner relationships;
- evidence source, verification scope, last-checked time, validity window, expiry and revocation;
- a consistent read-only profile/API that complements existing identity/registry sources.

This is a hypothesis, not a proven gap. Customer interviews and a standards/technical review must establish whether existing systems already meet the need.

## Critical interoperability risk

The repository's proof implementation describes itself as a project-specific v0.1 profile and explicitly does not claim full RFC 8785 JSON Canonicalization Scheme conformance. That may be acceptable for a clearly labelled prototype, but it is a reason not to advertise the proof format as a universal standard. An independent engineer should review whether to retain it as an internal demo, add formal conformance tests, or adopt an established verifiable-credential/proof profile. Do not silently change cryptographic formats without migration and verification tests.

## Decision and next steps

1. Keep the global ambition but avoid claiming universal trust or legal certification.
2. Select one initial buyer workflow based on real interviews.
3. Build interoperability around existing authoritative sources where useful.
4. Ask an independent identity/security engineer to review the proof model, threat model, authorization boundary and expiry/revocation behaviour.
5. Update positioning only after customer evidence supports the claimed difference.

This document is a preliminary strategic screen, not an exhaustive competitor analysis or legal/standards certification.

## Expanded competitor review

See [COMPETITIVE-REVIEW-2026-12-27.md](./COMPETITIVE-REVIEW-2026-12-27.md) for the expanded public-source comparison. It distinguishes documented product boundaries from unverified claims that a competitor lacks a capability.

## Product gap remediation

See [PRODUCT-GAP-REMEDIATION-PLAN.md](./PRODUCT-GAP-REMEDIATION-PLAN.md) for the claim-level evidence strategy, prioritized integrations, acceptance criteria and pilot metrics.
