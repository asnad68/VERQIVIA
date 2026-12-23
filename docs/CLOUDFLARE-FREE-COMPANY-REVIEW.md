# Cloudflare Free Company-Review API

**Purpose:** this deployment provides the company-review status, invitation, mailbox-code and operator-review endpoints only. It does **not** deploy the broader enrollment, wallet-authentication, billing or organization-identity API.

## Deployment and limits

The configured Render workspace rejected the Free Blueprint with `need_payment_info` before creating a service. This path uses one Cloudflare Worker and one Cloudflare D1 database on their Free plans; it does not require an always-running server or PostgreSQL. Free-plan quotas apply, and this is not a production uptime or backup guarantee. Do not store sensitive company documents or rely on this pilot for legally critical decisions.

Official references:
- [Workers pricing and limits](https://developers.cloudflare.com/workers/platform/pricing/)
- [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/)
- [Cloudflare API token permissions](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)

## Credentials and deployment

Account administration must be performed by the project owner or an authorized adult operator. Credentials are never requested in ChatGPT and must not be committed to the repository.

The GitHub Actions deployment expects the Cloudflare deployment secrets and private admin/code-hashing secrets to be stored in **Settings → Secrets and variables → Actions**. The optional `RESEND_API_KEY` was absent from the last recorded deployment. Without it, email delivery is unavailable and the provider smoke test is skipped. Never use a placeholder or fake key, and never paste keys or passwords into chat, issues, pull requests, or source files.

The deployment workflow can create or reuse the D1 database, apply migrations, deploy the Worker, check readiness, and dispatch the GitHub Pages deployment. A successful readiness response means the Worker can reach D1; it does not prove email delivery or company-confirmation validity.

The workflow is designed not to create Render, Supabase, PostgreSQL, wallet, billing, or identity-enrollment resources. It does not turn on company-review email invitations.

## Email status and consent-first design

The latest recorded Worker deployment succeeded and its Worker/D1 readiness, canonical-domain CORS, and authenticated-admin checks passed. The Resend provider smoke test was skipped because `RESEND_API_KEY` was not configured. **Real email delivery has not been tested, and company-review invitations must remain disabled.**

The repository configuration has now been aligned to the canonical website and verified sending subdomain:
- Public site origin: `https://verqivia.ir`
- Sender: `VERQIVIA <notifications@mail.verqivia.ir>`
- Sender domain: `mail.verqivia.ir`
- `NOTHING_COMPANY_REVIEW_ENABLED` remains `false`

This is the committed configuration; the currently deployed Worker will not use these updated values until the deployment workflow runs again. The test recipient secret currently uses Resend's simulator address, `delivered@resend.dev`, which is **not a real inbox**. Before a real test, an authorized adult operator must configure a valid `RESEND_API_KEY`, change `NOTHING_EMAIL_TEST_RECIPIENT` to a real mailbox whose owner has agreed to receive the test, and run the deployment workflow. Never paste the API key into ChatGPT or commit it to source files.

**Do not use this workflow for unsolicited cold B2B email.** Initial contact with an organization must use an appropriate channel and comply with the recipient's consent and the email provider's policies. The safer default is an organization-initiated flow: an organization representative visits VERQIVIA, requests a review, and explicitly asks to receive the relevant transactional email. Only send one-time access codes or status notifications that the recipient has requested or consented to receive. Do not enable invitations merely because DNS is verified.

Do not switch `NOTHING_COMPANY_REVIEW_ENABLED` to `true` until the product's consent flow and provider-policy compliance have been reviewed, email has been tested with a real authorized inbox, and an independent review process is ready. Do not automatically contact SpaceX or any other organization from this service.

## Safety properties

- Missing or unavailable D1 returns an API error. The Worker never falls back to a fake “confirmed” status.
- Browser API calls allow the canonical origins `https://verqivia.ir`, `https://www.verqivia.ir`, and the legacy `https://asnad68.github.io` origin. Administrator endpoints require the private bearer-token secret.
- Invitation tokens and one-time codes are never stored in plaintext.
- Codes expire after 10 minutes, can be sent no more than three times per invitation (with a 60-second cooldown), and have no more than five verification attempts.
- Mailbox-code possession proves access to that mailbox only. It does not prove legal identity or authority to act for the organization.
- Responses remain `RESPONSE_RECEIVED_UNVERIFIED` until an operator independently checks the representative and authority evidence. Only claims expressly confirmed by the respondent may be approved; active confirmations expire after 90 days and can be revoked.
- Sending or opening an email never turns a record green. The website may show “not requested”, “awaiting confirmation”, or an explicit unavailable state.
- The broader enrollment and wallet features remain disabled. This Worker does not make the entire VERQIVIA backend live.

## Local checks

With Node.js 22 or newer, run:

```sh
npm run test:worker
```
