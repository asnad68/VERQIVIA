# VERQIVIA — Technical Partner Brief
**Prepared:** 1 January 2027  
**Project:** https://asnad68.github.io/VERQIVIA/  
**Repository:** https://github.com/asnad68/VERQIVIA

## One-line summary
VERQIVIA is an experimental business-identity and claim-verification project. The narrow product hypothesis to test first is: **help a marketplace or procurement team check whether a supplier's claimed business domain and selected identity claims are currently supported by evidence, and make expiry/revocation visible through a simple profile and API.**

This is a hypothesis, not a validated market need. We are seeking an independent technical assessment and a development partner to decide whether it can become a useful, secure product.

## Current state — transparent, not overstated

The public repository includes:
- Python API source, API contracts/OpenAPI, portable verification profiles and JSON schemas
- Static web demo and a company-facing portal prototype
- PostgreSQL adapter/migrations and a Cloudflare Worker + D1 company-review/identity API
- Organization registration, session/role, claim-dispute and audit-history code paths
- Automated unit/integration/container checks, CodeQL, dependency automation, backup scripts and operational documentation

### Verified work as of 1 January 2027

- **Dependency remediation:** PR [#79](https://github.com/asnad68/VERQIVIA/pull/79) was merged. Both `requirements-prod.txt` and `requirements-dev.txt` pin `dnspython==2.9.2`, replacing the vulnerable earlier pin. The individual Dependabot alert dashboard still needs an owner-side check to confirm GitHub has closed every related alert; no alert was dismissed manually as a substitute for a fix.
- **Recovery:** an isolated D1 restore drill passed earlier in the project. The encrypted Cloudflare configuration export and recovery-input validation also passed. The relative-path bug in the manual [Cloudflare reconstruction workflow](../.github/workflows/cloudflare-reconstruction-drill.yml) was fixed and merged. The next run [#53192634980](https://github.com/asnad68/VERQIVIA/actions/runs/53192634980) correctly applied all four migrations to a temporary D1 and uploaded a temporary Worker, but failed during first-deploy subdomain setup with Cloudflare API error `10007`. Its sanitized report confirms the temporary Worker and D1 were deleted and no production resources were modified. A bounded retry for this specific first-deploy visibility error is now in the pending workflow fix; a successful remote reconstruction is still unproven.
- **Backups:** a current complete recovery-backup artifact was generated successfully by [run #53130793386](https://github.com/asnad68/VERQIVIA/actions/runs/53130793386) on 1 January 2027. Artifact ID `18397503736` expires on 1 April 2027; retain an encrypted copy outside GitHub before then and keep the passphrase separately.
- **Automated checks:** the path-fix [PR #87](https://github.com/asnad68/VERQIVIA/pull/87) was merged to `main` at commit `e653a0c6d24f2abb6920a2f77b667aeb579d892f`. The post-merge repository test and Security Analysis workflows both completed successfully on that exact `main` commit. These prove repository-level checks, not a production security review.
- **Monitoring:** a periodic readiness check exists and a recent run passed, but it runs periodically rather than providing staffed 24/7 response. The synthetic failure-and-recovery alert path still needs an operator-run test with evidence recorded.
- **Domain:** the GitHub Pages URL below remains the safe project reference. The custom domain `verqivia.ir` still requires independent confirmation of HTTPS, redirects and canonical behavior before it should be treated as a closed production-release gate.

These checks and artifacts do **not** prove that VERQIVIA is independently audited, production-secure, commercially validated, or ready to process confidential customer data.

The repository owner reports that main-branch safeguards were configured in GitHub on 31 December 2026. The connected GitHub integration could not independently read the branch-protection settings, so verify the active rule and required checks in repository Settings before relying on them as a release control for outside contributions.

### Remaining material gaps

- No paying customers, verified pilot customers, or revenue are evidenced in the repository. Do not imply commercial traction without new evidence.
- No independent security assessment or penetration-test report is documented.
- The legal controller/responsible entity, privacy notice, lawful basis, processor/location inventory, approved retention schedule and tested end-to-end deletion process are not complete.
- OIDC/SSO is not configured. Billing, crypto/wallet functionality, broad public registration, and production issuance must remain disabled until separately reviewed and approved.
- There is no `LICENSE` file at the repository root. Intended intellectual-property and contribution terms need to be clarified before accepting substantial third-party code or transferring rights.
- Keep pilot information synthetic or public-source until the legal, privacy, recovery and security gates are accepted and documented.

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
