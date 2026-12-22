# Cloudflare Free Company-Review API

**Purpose:** an alternative deployment for the company-review status, invitation, mailbox-code and operator-review endpoints only. It does **not** deploy the broader enrollment, wallet-authentication, billing or organization-identity API.

## Why this path

The configured Render workspace rejected the Free Blueprint with `need_payment_info`, before creating any service. Repeatedly retrying that blueprint cannot fix the account-level block. This path uses one Cloudflare Worker and one Cloudflare D1 database on their Free plans; it does not require an always-running server or a PostgreSQL connection. No paid plan is selected or configured.

Current official plan references:
- [Workers pricing and limits](https://developers.cloudflare.com/workers/platform/pricing/)
- [D1 pricing and limits](https://developers.cloudflare.com/d1/platform/pricing/)
- [Cloudflare API token permissions](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)

Free-plan quotas still apply. The service may return errors when limits are exhausted, and no free plan is a production uptime or backup guarantee. Do not store sensitive company documents or rely on this pilot for legally critical decisions.

## One-time setup

These account steps require the project owner's Cloudflare and Resend logins; credentials are never requested in ChatGPT and must not be committed to the repository.

1. Create/sign in to a Cloudflare account and enable the account's `workers.dev` subdomain if Cloudflare prompts for it.
2. In Cloudflare, create an API token with permission to **edit Workers scripts**, **edit D1**, and **read account settings** (needed to confirm the `workers.dev` subdomain). Restrict it to the account that will host VERQIVIA.
3. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add these five required deployment secrets:
   - `CLOUDFLARE_API_TOKEN`: token created in step 2.
   - `CLOUDFLARE_ACCOUNT_ID`: the account ID displayed in Cloudflare.
   - `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN`: a new random secret at least 32 characters long.
   - `NOTHING_COMPANY_REVIEW_SECRET`: a different new random secret at least 32 characters long; it salts one-time-code hashes.
   - `NOTHING_EMAIL_TEST_RECIPIENT`: initially set this to `delivered@resend.dev`, Resend's documented test-delivery recipient. This simulates a provider delivery event; it is not your real inbox.

   `RESEND_API_KEY` is optional for the initial Cloudflare deployment. Without it, the Worker and D1 database can be deployed and checked, but email sending and the provider smoke test remain unavailable. Add this secret later when a valid Resend key is ready; never use a placeholder or fake key.
   
   Use a password manager to generate the two random secrets. Never paste them into an issue, pull request, source file, or this chat.
4. After the Cloudflare code is merged into `main`, relevant changes to the Worker, `wrangler.toml`, or this deployment workflow automatically redeploy the existing Worker. You can also run **Actions → Deploy free Cloudflare company-review API → Run workflow** manually. The workflow reuses the existing D1 database and Worker, applies pending migrations, stores configured secrets, checks live readiness, verifies browser CORS and public status access from `https://verqivia.ir`, runs the Resend provider smoke test only when `RESEND_API_KEY` is present, connects the public site to the HTTPS API, and dispatches the GitHub Pages deployment.
5. The workflow summary prints the Worker origin. A successful readiness response means the Worker can reach D1; it does not prove email delivery or company-confirmation validity.

The workflow creates only one D1 database and one Worker. It does not create Render, Supabase, PostgreSQL, wallet, billing, or identity-enrollment resources. It does not turn on company-review outreach.

## Email setup and test result

The initial sender is `VERQIVIA <onboarding@resend.dev>`; the invitation flag stays false. If `RESEND_API_KEY` has not been configured, the deployment skips the provider smoke test and email sending remains unavailable. When a valid key is later added, use `delivered@resend.dev` as the initial `NOTHING_EMAIL_TEST_RECIPIENT`: Resend documents this address for simulating a delivered test. The workflow verifies that the API request is accepted by Resend; it does **not** verify delivery to a real mailbox.

Resend's test sender is only for isolated tests and must not be used for company outreach. Once a sender domain you control is verified, change the `NOTHING_EMAIL_TEST_RECIPIENT` GitHub secret to a real inbox you control, rerun the workflow, and manually confirm that the email arrived and appears in provider logs. If a provider test fails, the API can still be deployed, but do not use invitations.

Before real company outreach:

1. Add a dedicated sending subdomain such as `mail.verqivia.ir` in Resend and verify it using the exact DNS records Resend displays. Resend recommends a subdomain to keep sending reputation separate. In Cloudflare, add those records as **DNS only**; do not enable Resend inbound/receiving unless you deliberately want to route mail there.
2. After Resend marks the sender domain verified, update `NOTHING_EMAIL_FROM` and `NOTHING_COMPANY_REVIEW_SENDER_DOMAIN` in `wrangler.toml` to an address/domain on that verified subdomain (for example, `VERQIVIA <notifications@mail.verqivia.ir>` and `mail.verqivia.ir`).
3. Change the `NOTHING_EMAIL_TEST_RECIPIENT` secret to an inbox you control, rerun the workflow, and verify actual receipt. Only after that, change `NOTHING_COMPANY_REVIEW_ENABLED` from `"false"` to `"true"`, then merge the change and rerun the deployment workflow.
4. Independently validate the official recipient and evidence for each requested claim. Do not send an invitation to SpaceX or another organization before these checks.

## Safety properties

- Missing or unavailable D1 returns an API error. The Worker never falls back to a fake “confirmed” status.
- Browser API calls allow the canonical website `https://verqivia.ir`, its `www` alias, and the legacy GitHub Pages origin; administrator endpoints require the private bearer-token secret.
- Invitation tokens and one-time codes are never stored in plaintext.
- Codes expire after 10 minutes, can be sent no more than three times per invitation (with a 60-second cooldown), and have no more than five verification attempts.
- Mailbox-code possession proves access to that mailbox only. It does not prove legal identity or authority to act for the organization.
- Responses remain `RESPONSE_RECEIVED_UNVERIFIED` until an operator independently checks the representative and authority evidence. Only claims expressly confirmed by the respondent may be approved; active confirmations expire after 90 days and can be revoked.
- The production website may show “not requested”, “awaiting confirmation”, or an explicit unavailable state; sending or opening an email never turns the record green.
- The broader enrollment and wallet features remain disabled. This Worker does not make the entire VERQIVIA backend live.

## Local checks

With Node.js 22 or newer, run:

```sh
npm run test:worker
```
