# VERQIVIA — Technical Partner Brief
**Prepared:** 4 December 2026  
**Project:** https://asnad68.github.io/VERQIVIA/  
**Repository:** https://github.com/asnad68/VERQIVIA

## One-line summary
VERQIVIA is an experimental business-identity and claim-verification project. The narrow product hypothesis to test first is: **help a marketplace or procurement team check whether a supplier's claimed business domain and selected identity claims are currently supported by evidence, and make expiry/revocation visible through a simple profile and API.**

This is a hypothesis, not a validated market need. We are seeking an independent technical assessment and a development partner to decide whether it can become a useful, secure product.

## Current state — transparent, not overstated
The public repository currently includes:
- Python API source and API contract/OpenAPI specification
- Portable verification profile and JSON schemas
- Static web demo / portal prototype
- PostgreSQL adapter, migration and synthetic demo-seed scripts
- Automated unit and integration test suites and GitHub Actions workflows
- Deployment and security documentation

Recent merged work includes a design-only gate for safe domain-verification renewal and API-ingestion tests that reject cross-identity and cross-claim event supersession. The PR-level GitHub Actions run for those ingestion tests passed unit tests, PostgreSQL integration tests, and all container builds before merge. These are repository checks only; they do **not** prove that the service is deployed, production-secure, independently audited, or commercially validated.

The default `main` branch currently has no branch-protection rule enforcing required CI checks. Configure branch protection and required status checks before relying on CI as a mandatory merge gate for outside contributions.

As of 4 December 2026:
- The latest infrastructure status recorded in the project on 3 December says the connected Render workspace had no live API or PostgreSQL service and Portal API/OIDC was not configured. This was not rechecked during this repository-only update; reconfirm the workspace before making a current deployment claim.
- No paying customers, verified pilot customers, or revenue are documented in the project. Do not imply commercial traction without new evidence.
- No independent security audit is documented.
- Billing, crypto/wallet functionality, broad public registration, and production issuance must remain disabled until separately reviewed and approved.
- The repository does not currently include a LICENSE file. The project's intended IP and contribution terms need to be clarified before accepting substantial third-party code or transferring rights.

## The first pilot we want to prove
Avoid building every possible feature. Start with one narrow workflow:

1. A synthetic or consenting pilot supplier has a canonical VERQIVIA profile.
2. Domain control is supported with a documented, time-bounded verification method.
3. A public read-only page/API reports the precise status and freshness of the relevant claim.
4. An expired, not-yet-valid, revoked, or unknown claim is clearly distinguished from a current verified claim.
5. The verifier can inspect evidence metadata and last-check/expiry information without being shown secrets.
6. Only after independent testing should a real organization be invited into a controlled pilot.

The first commercial question is whether a marketplace, procurement team, SaaS platform, or supplier-onboarding team has enough pain around domain/organization impersonation or stale supplier claims to adopt and pay for this.

## What kind of technical partner is needed
Best fit: a senior backend/security engineer or technical co-founder with demonstrable experience in several of:
- Python API design and production operations
- PostgreSQL, migrations and data integrity
- OAuth/OIDC, DNS/domain-control proofs, identity/authorization boundaries
- Cryptographic signatures / verifiable credentials and evidence handling
- Security threat modelling, tests, logs, backups and recovery
- Cloud deployment and small, maintainable product architecture

The project would benefit from someone willing to challenge the existing architecture and remove unnecessary complexity. A rewrite is not assumed to be needed; neither is continued development assumed to be justified before technical and customer validation.

## First-stage scope (time-boxed review)
The first engagement should produce a short, written assessment before anyone commits to a long build:
1. Reproduce the repository's tests/build checks independently.
2. Review authorization, domain proof, claim expiry/revocation, persistence, and secrets handling.
3. Identify critical/high risks and missing production controls.
4. Recommend the smallest viable pilot and estimate effort/cost.
5. Make a go/no-go recommendation based on evidence, not optimism.

Only after the review should the parties decide whether to build a pilot, pause, or pursue an acquisition.

## Possible collaboration structures
No salary-funded engineering contract is currently committed. Subject to technical and legal due diligence, possible discussions include:
- a technical co-founder arrangement with clearly defined responsibilities, vesting, milestones and IP terms; or
- a transfer/acquisition of the project's agreed assets for an agreed consideration.

No equity percentage, valuation, sale price or funding is promised in this brief. No project credential, account ownership, secret key, or administrative access should be transferred before identity checks, written terms and a secure handover plan. Passwords and secrets must never be pasted into a public issue or this document.

## What to send when responding
Please provide:
- GitHub/portfolio links and the relevant production systems you have shipped
- Which areas you can assess personally (not just advise on)
- Your proposed first-stage review deliverables and timeline
- Whether you are exploring co-founder/equity collaboration, paid work, or an acquisition
- Any conflicts of interest relevant to business-identity or verification products

The founder welcomes direct criticism and does not want inflated claims about the current state.

## Important boundaries
This project is not a government registry, legal certification, trademark database, credit score, or proof that every claim about a company is true. Any pilot must state exactly what was checked, by which method, when, and with what limitations.
