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
3. In the GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add these six secrets:
   - `CLOUDFLARE_API_TOKEN`: token created in step 2.
   - `CLOUDFLARE_ACCOUNT_ID`: the account ID displayed in Cloudflare.
   - `RESEND_API_KEY`: a Resend API key.
   - `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN`: a new random secret at least 32 characters long.
   - `NOTHING_COMPANY_REVIEW_SECRET`: a different new random secret at least 32 characters long; it salts one-time-code hashes.
   - `NOTHING_EMAIL_TEST_RECIPIENT`: an email inbox you control and can check.
   
   Use a password manager to generate the two random secrets. Never paste them into an issue, pull request, source file, or this chat.
4. After the Cloudflare code is merged into `main`, open **Actions → Deploy free Cloudflare company-review API → Run workflow**. The workflow validates all required secrets before it creates anything; finds or creates one D1 database; applies the schema; deploys the Worker; stores secrets; checks live readiness; attempts one test message to the configured mailbox; connects the public site to the deployed HTTPS API; and dispatches the GitHub Pages deployment.
5. The workflow summary prints the Worker origin. A successful readiness response means the Worker can reach D1; it does not prove email delivery or company-confirmation validity.

The workflow creates only one D1 database and one Worker. It does not create Render, Supabase, PostgreSQL, wallet, billing, or identity-enrollment resources. It does not turn on company-review outreach.

## Email setup and test result

The initial sender is `VERQIVIA <onboarding@resend.dev>`; the invitation flag stays false. The workflow attempts one email to `NOTHING_EMAIL_TEST_RECIPIENT`. If Resend accepts the request, the workflow reports provider acceptance, **not** inbox delivery. Check the controlled inbox and Resend's delivery logs manually.

Resend's test sender is only for isolated tests and must not be used for company outreach. If the test send fails because Resend requires a verified sender domain, the API can still be deployed, but do not use invitations yet.

Before real company outreach:

1. Verify a sender domain that VERQIVIA controls in Resend, including the exact DNS records supplied by Resend.
2. Update `NOTHING_EMAIL_FROM` and `NOTHING_COMPANY_REVIEW_SENDER_DOMAIN` in `wrangler.toml` to that verified domain/address.
3. Change `NOTHING_COMPANY_REVIEW_ENABLED` from `"false"` to `"true"` only after a real test reaches the controlled inbox, then merge the change and rerun the deployment workflow.
4. Independently validate the official recipient and evidence for each requested claim. Do not send an invitation to SpaceX or another organization before these checks.

## Safety properties

- Missing or unavailable D1 returns an API error. The Worker never falls back to a fake “confirmed” status.
- Browser API calls are restricted to `https://asnad68.github.io`; administrator endpoints require the private bearer-token secret.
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
