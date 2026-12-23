# VERQIVIA Strategy Room — North Star and Operating Charter

Date: 3 December 2026  
Chair / coordinator: ChatGPT (AI assistant)  
Founder / originator of product idea and vision: Mahdi Haddadi

## North-star ambition
VERQIVIA aims to become a universal, interoperable verification layer for business identity and brand relationships across the digital economy. The founder's “oxygen” analogy expresses the long-term ambition: make reliable inspection of selected identity claims, official domains, and authorized commercial relationships a critical utility for digital trade. This is an ambition, not yet validated demand.

## Council roles
The AI assistant coordinates simulated roles: product strategist, technical architect/security reviewer, optimistic and skeptical enterprise-buyer personas, business coach, brand strategist, content strategist/copywriter/storyteller, and IP-risk reviewer. These are role-play simulations, not recruited human experts or actual customer endorsements. Real customer discovery and independent technical review are still required.

## Session 001 decision
Keep the global ambition but prove one narrow workflow first. Test these initial segments: (1) brand teams managing official domains and authorized partners; (2) B2B marketplaces/supplier onboarding; (3) procurement/vendor-risk teams. Select based on real interviews, recurring pain, current workaround, integration feasibility, and willingness to sponsor a pilot.

Differentiation hypothesis: a portable evidence-linked record for selected claims with clear scope, source, freshness, expiry, and revocation. Complement existing domain, identity, registry, anti-fraud and LEI/vLEI systems; do not claim to replace them.

## Session 002 — 4 December 2026

The second strategy session reviewed the competitive landscape, narrowed the initial customer hypothesis to supplier onboarding, and made customer discovery the next priority over feature expansion. See [the full decision record](STRATEGY-ROOM-SESSION-002-2026-12-04.md). These are hypotheses and operating decisions, not evidence that buyers have validated the product.

## Session 003 — 4 December 2026: post-quantum security

The strategy room elevated post-quantum cryptography to a P0 architecture priority. The current Ed25519 proof layer is not PQC-resistant; the immediate work is crypto-dependency inventory and versioned crypto agility, followed by standard-based signature evaluation and independent review. This does not imply that current quantum computers can break all deployed cryptography or that VERQIVIA can make third-party platforms quantum-resistant. See [Strategy Room Session 003](STRATEGY-ROOM-SESSION-003-2026-12-04.md) and the detailed migration gates in [POST-QUANTUM-CRYPTOGRAPHY-STRATEGY.md](POST-QUANTUM-CRYPTOGRAPHY-STRATEGY.md).

## Technical status — updated 23 December 2026

The public GitHub Pages site now reads identity data from the persistent Cloudflare Worker API. The Worker + D1 deployment applies the identity schema migration and seeds the two public demo records. The API serves identity, verification-event, evidence, procedure-version, proof and portable-profile reads. The signed synthetic record `NTH-000001` and the public-source research record `NTH-000002` are stored separately; only the synthetic record has the VERQIVIA demo Ed25519 proof.

The controlled write route is administrator-only and requires revision checks for changes. Evidence, events, procedure versions and proof IDs are immutable after publication. This solves the previously identified gap between static demo records and persistent identity reads, but it does not yet provide public registration or organization self-service edits.

The organization Portal remains local-draft only because public OIDC values and the separate organization write/authentication path remain unconfigured. Public company invitations, wallet login and payments are disabled. The Render workspace has not provisioned an API or database, and no paid Render service was created.

The current main CI run [#1057](https://github.com/asnad68/VERQIVIA/actions/runs/51423649721) passed the main and PostgreSQL test jobs; the container-build job was still finishing at the last status check. The next product priority is organization-scoped authentication/authorization, then lifecycle and operational review. Preserve the north star: **Identity → Claim → Evidence → Verification → Lifecycle**. Do not divert effort to payments, bulk outreach or unrelated feature expansion.

## Two-week delivery rule
See [DELIVERY-PLAN-TO-2026-12-17.md](DELIVERY-PLAN-TO-2026-12-17.md). Target a reproducible controlled-pilot candidate, not an unsafe claim of global production readiness. Do not enable public registration, payments or wallet/crypto functions to force a deadline.

## Founder and IP protections
Document Mehdi Haddadi as originator of the product idea and vision. This attribution alone does not determine legal ownership of every code line. Before accepting major outside contributions or selling/transferring assets, inventory contributors, dependencies, licenses, accounts and assets; clarify rights with qualified legal advice; use written terms. Never publish secrets or account credentials.

## Evidence standard
Clearly label Observed, Hypothesis and Unknown. Simulated personas are for stress-testing, not validation. No invented customers, revenue, deployment, audit or endorsements.