# VERQIVIA Release Readiness

**Purpose:** one place to distinguish verified engineering work from capabilities that still need external infrastructure.

## Deployment snapshot (last checked: 20 December 2026)

- **Public website:** GitHub Pages deploy and its public demo/signature smoke check passed on the latest verified publish before the current UI hardening change.
- **Company review code:** merged to `main` in commit `2d6182bd800666d6635bfb42d0f10172a3255543`; a later configuration-only change separates the company-review API origin from enrollment.
- **Automated validation:** the company-review backend has passed Python unit tests, PostgreSQL integration tests (including a mocked provider email through invite → mailbox code → response → operator approval → public claim status), and three production Docker image builds.
- **Live backend:** **not yet deployed** on `main`. The public API base remains intentionally empty there, and scheduled backend-health runs are skipped because no API origin is configured.
- **Render:** the free Blueprint plan returned `need_payment_info` in the checked workspace. No service or database was created; repeated retries will not resolve this account-level blocker.
- **Alternate company-review deployment:** the Cloudflare Worker + D1 implementation and manual deployment workflow were merged to `main` in commit `3ff35778a4ef2573b63d37105bc7fee85eb331b2`, and the deployment workflow was subsequently hardened to allow Worker/D1 provisioning before an email-provider key is available. No Cloudflare Worker or D1 database has been provisioned; this path is not yet live. It covers company-review endpoints only, not the broader enrollment or wallet APIs.
- **Live email:** **not tested with an external provider**. No real Resend key or controlled test mailbox has been configured in the deployment.
- **Organization outreach:** disabled by default; no SpaceX invitation has been sent.

## Release gates — keep these fail-closed

1. **Choose the intended API:** use the Cloudflare Worker route for the company-review/email endpoints only; the original Render/Supabase guide remains a separate, not-yet-deployed path for the full PostgreSQL-backed enrollment API. Do not retry the configured Render blueprint until `need_payment_info` is resolved.
2. **Secrets:** set deployment credentials only in GitHub Actions Secrets and Cloudflare Worker secrets. `RESEND_API_KEY` is optional for initial Worker/D1 deployment; without it, email remains unavailable and the provider smoke test is skipped. Never commit secrets, paste them into an issue, or send them in chat.
3. **Deployment:** add the documented GitHub Actions secrets, then manually run `Deploy free Cloudflare company-review API`. Verify `/readyz` returns `status=ready` and `database=true`.
4. **Email sender:** use the Resend `onboarding@resend.dev` sender only for isolated tests. For organization outreach, verify a sender domain that VERQIVIA controls, configure the exact SPF/DKIM records, and prove a test message reached the controlled inbox.
5. **Public configuration:** the deployment workflow connects the public status page only after the Worker is deployed and ready. It must show explicit not-requested/unavailable states and never invent a live confirmation.
6. **Real smoke test:** confirm inbox receipt and provider logs; exercise invitation expiry, wrong-domain email, wrong/reused code, duplicate response, and claim-by-claim choices against the deployed database.
7. **Authority review:** a domain mailbox code is not proof of legal identity or authority. Before publishing a company-confirmed label, an operator must independently validate the reviewer and authority, record supporting evidence and a review note, approve only claims explicitly confirmed, and set a finite expiry. Test revocation and expiry publicly.
8. **Outreach:** only after gates 1–7 pass may an invitation be manually addressed to an official organizational contact. Sending or opening a message must never turn a record green.

## Claim language

VERQIVIA is an experimental verification-layer project, not a government registry, legal certification service, trademark register, or universal authenticity guarantee. A confirmed label applies only to the listed claim(s), method, evidence and validity window. Product catalogue matches, domain control, mailbox access and physical-item authenticity are separate claims.

## Evidence links

- [GitHub repository](https://github.com/asnad68/VERQIVIA)
- [Public website](https://asnad68.github.io/VERQIVIA/)
- [Cloudflare Free company-review deployment](CLOUDFLARE-FREE-COMPANY-REVIEW.md)
- [Original full-backend free-tier deployment guide](FREE-TIER-DEPLOYMENT.md)
- [Company confirmation outreach policy](COMPANY-CONFIRMATION-OUTREACH.md)
- [Product authenticity search proposal](PRODUCT-AUTHENTICITY-SEARCH.md)
