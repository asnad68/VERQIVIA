# VERQIVIA Release Readiness

**Purpose:** one place to distinguish verified engineering work from capabilities that still need external infrastructure.

## Deployment snapshot (last checked: 19 December 2026)

- **Public website:** GitHub Pages deploy and its public demo/signature smoke check passed on the latest verified publish before the current UI hardening change.
- **Company review code:** merged to `main` in commit `2d6182bd800666d6635bfb42d0f10172a3255543`; a later configuration-only change separates the company-review API origin from enrollment.
- **Automated validation:** the company-review backend has passed Python unit tests, PostgreSQL integration tests (including a mocked provider email through invite → mailbox code → response → operator approval → public claim status), and three production Docker image builds.
- **Live backend:** **not deployed**. The public API base remains intentionally empty, and scheduled backend-health runs are skipped because no API origin is configured.
- **Render:** the free Blueprint plan returned `need_payment_info` in the checked workspace. No service or database was created.
- **Live email:** **not tested with an external provider**. The repository has an HTTPS provider adapter, but a real Resend key and controlled test mailbox have not been configured.
- **Organization outreach:** disabled by default; no SpaceX invitation has been sent.

## Release gates — keep these fail-closed

1. **Database:** create/provision a Supabase PostgreSQL project; create the least-privileged runtime and migration roles; run the documented manual migrations; confirm `schema_migrations` reaches version 19.
2. **API:** deploy only the one Free web service shown by the Render Blueprint. If Render reports `need_payment_info`, stop and resolve the account requirement or select an authorized alternative—do not create a paid resource as a workaround.
3. **Secrets:** put the runtime DSN, Resend key, test recipient, review admin token, and review secret only in the relevant provider's secret/environment settings. Never commit them or paste them into an issue.
4. **Email sender:** verify a domain that VERQIVIA controls and configure its exact SPF/DKIM records with the provider. Keep company outreach disabled until this works. The Resend test sender is for an isolated test only.
5. **Public configuration:** set `NOTHING_COMPANY_REVIEW_API_BASE` (or the existing enrollment API base) only to the actual live HTTPS API origin. The public website must display a visible “Live status not connected” state when there is no configured API; it must not silently imply a live result.
6. **Real smoke test:** send one test message to an inbox controlled by the project owner; confirm inbox receipt and provider logs; exercise invitation expiry, wrong-domain email, wrong/reused code, duplicate response, and claim-by-claim choices against the deployed database.
7. **Authority review:** a domain mailbox code is not proof of legal identity or authority. Before publishing a company-confirmed label, an operator must independently validate the reviewer and its authority, record the evidence and note, select only claims explicitly confirmed, and set a finite expiry. Test revocation and expiry publicly.
8. **Outreach:** only after gates 1–7 pass may an invitation be manually addressed to an official organizational contact. Sending or opening a message must never turn a record green.

## Claim language

VERQIVIA is an experimental verification-layer project, not a government registry, legal certification service, trademark register, or universal authenticity guarantee. A confirmed label applies only to the listed claim(s), method, evidence and validity window. Product catalogue matches, domain control, mailbox access and physical-item authenticity are separate claims.

## Evidence links

- [GitHub repository](https://github.com/asnad68/VERQIVIA)
- [Public website](https://asnad68.github.io/VERQIVIA/)
- [Free-tier deployment instructions](FREE-TIER-DEPLOYMENT.md)
- [Company confirmation outreach policy](COMPANY-CONFIRMATION-OUTREACH.md)
- [Product authenticity search proposal](PRODUCT-AUTHENTICITY-SEARCH.md)
