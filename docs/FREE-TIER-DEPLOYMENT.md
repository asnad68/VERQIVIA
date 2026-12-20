# VERQIVIA Free-Tier Pilot Deployment

**Status:** deployment plan and automation; not yet deployed. The configuration is intentionally a pilot/demo setup, not production infrastructure.

> **Current blocker:** the configured Render workspace returned `need_payment_info` before creating any service. Do not keep retrying this Blueprint or create a paid resource as a workaround. For the narrower company-review/email API, see [Cloudflare Free Company-Review API](CLOUDFLARE-FREE-COMPANY-REVIEW.md). That Worker does not replace this guide's broader PostgreSQL-backed enrollment API; this guide remains an un-deployed option for that separate backend.

## Architecture

- **Public website:** GitHub Pages remains the static public frontend.
- **Backend:** one Render Free Docker Web Service using `Dockerfile.enrollment`.
- **Database:** an external Supabase Free PostgreSQL project. No Render database is created.
- **Schema migrations:** a manual GitHub Actions workflow, using separate application and migration credentials.
- **Monitoring:** a GitHub Actions scheduled health check every six hours. It calls the real `/readyz` endpoint, which checks that the application can reach PostgreSQL and that the expected schema is present.

The deployment deliberately uses one Render web service. Do not add a separate worker, cron service, or Render database to this free-tier blueprint.

## Important limits

This is a low-cost prototype path, not a way to remove free-tier limits:

- Render Free web services sleep after 15 minutes without inbound traffic and take about one minute to wake. They have ephemeral filesystems and can restart at any time.
- Render grants 750 Free instance hours per workspace per calendar month. Spun-down time does not consume those hours.
- The six-hourly check is for monitoring and a real database readiness observation. It is not a continuous keep-alive and does not promise 24/7 availability. Each check can wake the service, which will become eligible to sleep again after 15 minutes without inbound traffic.
- The GitHub Actions schedule may be delayed. A failed check is reported as a failed workflow run; notifications depend on the repository owner's GitHub notification settings.
- Supabase Free provides a small PostgreSQL database and may pause inactive projects. The readiness check queries the database several times daily, which can help avoid inactivity suspension, but Supabase does not guarantee that this will prevent every pause. A paused project may need to be restored in the Supabase Dashboard.
- Free tiers do not provide the backup, uptime, support, or recovery guarantees required for sensitive production records. Do not store sensitive business documents or rely on this pilot for legally critical decisions.

Official references:
- Render free limits: https://render.com/docs/free
- Render Blueprint reference: https://render.com/docs/blueprint-spec
- Supabase free-plan limits: https://supabase.com/pricing
- Supabase database pausing: https://supabase.com/docs/guides/platform/going-into-prod#free-plan

## Why this Blueprint has no pre-deploy command

Render's Blueprint reference says `preDeployCommand` is available only for paid web services, private services, and background workers. Therefore this Free web service does not use a pre-deploy migration command.

Instead, run the manual workflow **VERQIVIA Supabase PostgreSQL Migrations** after the database roles and GitHub repository secrets have been configured, but before expecting the backend's `/readyz` endpoint to return ready.

## Step 1 — Create a Supabase Free project

1. Create a Supabase project in a European region close to the Render Frankfurt service, if available.
2. Keep the project on the Free plan. Do not enable a paid add-on or upgrade.
3. Open the Supabase SQL Editor using the project's administrative database account.
4. Create three roles using the SQL template below. Replace each placeholder with a different long random password generated and kept in a password manager. Never commit passwords or paste them into GitHub files or ChatGPT.

~~~sql
CREATE ROLE nothing_migrator
  WITH LOGIN PASSWORD 'REPLACE_WITH_A_UNIQUE_STRONG_MIGRATOR_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

CREATE ROLE nothing_app
  WITH LOGIN PASSWORD 'REPLACE_WITH_A_DIFFERENT_STRONG_RUNTIME_PASSWORD'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- Billing/payment workers remain disabled in this pilot. The migration set
-- still expects this role to exist, so create it without login capability.
CREATE ROLE nothing_payment
  WITH NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT USAGE, CREATE ON SCHEMA public TO nothing_migrator;
~~~

If Supabase rejects role creation or a privilege statement, stop and inspect the exact database error. Do not grant superuser, BYPASSRLS, or broad ownership to the runtime role as a workaround.

5. In Supabase's Connect panel, copy the **Session pooler** connection details (IPv4-compatible) for the application role and migration role. Use the same project, database, and Session pooler host, but different usernames/passwords. Keep SSL enabled (for example, `sslmode=require`). Copy the exact usernames supplied/required by Supabase; pooled usernames may include the project reference.
6. Do not use the transaction pooler for this application unless it has been specifically tested with the configured psycopg connection pool.

## Step 2 — Add GitHub repository secrets

In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:

- `NOTHING_POSTGRES_APP_DSN`: the Session pooler DSN using the `nothing_app` credentials.
- `NOTHING_POSTGRES_MIGRATOR_DSN`: the Session pooler DSN using the `nothing_migrator` credentials.

These are two different secrets. Do not include either value in a commit, issue, pull request, log, or chat message.

Then open **Actions → VERQIVIA Supabase PostgreSQL Migrations → Run workflow**. The workflow runs `scripts/migrate_postgres.py`, which verifies that the migration connection authenticates as `nothing_migrator` and that the runtime and migration DSNs differ.

The migration set also checks for the `nothing_app` and `nothing_payment` roles. The payment role remains NOLOGIN in this pilot because payment enrollment is disabled.

## Step 3 — Create the Render Free web service

1. Create a Blueprint from the repository after this change is merged to `main`.
   - **Account-level stop condition:** in the checked workspace, Render returned `need_payment_info` while planning the Free Blueprint. No service was created. If the same occurs, stop here; do not approve a paid resource or substitute invented connection strings. Complete the account requirement or use an independently authorized hosting option, then re-plan and verify the exact resource list.
2. Carefully review the plan before applying it. It must show exactly one web service named `verqivia-enrollment-gateway`, plan `free`, and **no Postgres database or other paid resource**.
3. Supply the `NOTHING_POSTGRES_DSN` value when Render requests it. It must use the `nothing_app` role, not the migration role.
4. The Blueprint generates `NOTHING_DOMAIN_CHALLENGE_SECRET` on Render. Do not copy it into GitHub.
5. The flags for identity control, wallet authorization, and paid enrollment remain false initially. Do not turn them on until the relevant authentication, frontend configuration, and security checks are complete.
6. After the first deploy becomes live, copy the bare HTTPS service origin (for example, the service's own `.onrender.com` origin). Do not include a path or secret.

## Step 4 — Enable scheduled health monitoring

In GitHub, open **Settings → Secrets and variables → Actions → Variables** and create:

- `VERQIVIA_ENROLLMENT_API_ORIGIN`: the bare HTTPS origin of the Render service, with no path.

The **VERQIVIA Free Backend Health** workflow runs every six hours and can also be started manually. It retries the `/readyz` check for several minutes to accommodate Render cold starts. A green check requires both the API and PostgreSQL schema to be ready.

This monitoring does not keep Render continuously awake. Expect cold starts after idle periods.

## Step 5 — Configure and test server-side email delivery

Email is sent through the Resend HTTPS API from the backend. Do not configure SMTP or put an API key in GitHub Pages JavaScript. Render Free does not permit outbound SMTP on the usual mail ports.

1. Create a Resend account and make an API key. Keep it private.
2. Before contacting any organization, add and verify a sender domain you control in Resend. Follow the exact SPF/DKIM DNS records Resend provides. Do not use a company's domain as the VERQIVIA sender domain.
3. In the Render service's Environment page, set:
   - `RESEND_API_KEY`: your Resend API key.
   - `NOTHING_EMAIL_TEST_RECIPIENT`: an inbox you control and can check.
   - `NOTHING_EMAIL_FROM`: for the first isolated test, use `VERQIVIA <onboarding@resend.dev>`. Once a sender domain is verified, change this to an address at that verified domain, such as `VERQIVIA <reviews@your-domain.example>`.
   - `NOTHING_COMPANY_REVIEW_SENDER_DOMAIN`: leave blank during the test-only phase. Later, set it to the exact verified sending domain without `@`.
   - Keep `NOTHING_COMPANY_REVIEW_ENABLED=false` until the sender domain is verified and the end-to-end flow has been tested.
4. Render generates `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN` and `NOTHING_COMPANY_REVIEW_SECRET`. Do not put either in GitHub, a public issue, or a chat message. Read the admin token only from the Render Environment page when making an authorized admin call.
5. After the API service is live and the PostgreSQL migration reaches v19, run the email status check from a trusted terminal. Set `API_ORIGIN` to the service's bare HTTPS origin and `ADMIN_TOKEN` to the Render-generated admin token in your local shell:
   
   ```sh
   curl --fail-with-body --silent --show-error \
     -H "Authorization: Bearer $ADMIN_TOKEN" \
     "$API_ORIGIN/v1/admin/company-review/email-status"
   ```

6. Send a harmless test email only to the configured mailbox that you control:
   
   ```sh
   curl --fail-with-body --silent --show-error \
     -X POST -H "Authorization: Bearer $ADMIN_TOKEN" \
     -H "Content-Type: application/json" -d '{}' \
     "$API_ORIGIN/v1/admin/email/test"
   ```

   A response with `status=accepted_by_provider` proves that Resend accepted the API request; it does not prove inbox delivery. Check the recipient inbox and Resend delivery logs. Resend's default `onboarding@resend.dev` sender is for testing and must not be used for company outreach. See the [Resend testing guide](https://resend.com/docs/knowledge-base/what-is-a-test-domain).

7. Only after the verified sender domain, mail delivery, database migration, invitation page and response flow pass their tests should you set `NOTHING_COMPANY_REVIEW_ENABLED=true`. That flag is separate from the record's company-confirmation status. Sending a request never makes a record company-confirmed.

The admin invitation endpoint is `POST /v1/admin/company-review/request` and requires the admin bearer token. It accepts a company name, exact domain, recipient email at that domain, record ID/URL, and a bounded list of claim IDs, statements, and HTTPS source URLs. Do not use it to contact a real company until the sending domain is verified and the recipient route has been checked against an official source.

## Step 6 — Finish public configuration only after a live service exists

Do not change `site/config.js` until the service is deployed and verified. Then set the public enrollment API base to the verified HTTPS origin, and enable the appropriate frontend feature only after the backend flags and identity authentication method have been configured.

The initial Blueprint deliberately keeps:
- `NOTHING_IDENTITY_CONTROL_ENABLED=false`
- `NOTHING_WALLET_AUTH_ENABLED=false`
- `NOTHING_ENROLLMENT_ENABLED=false`

DNS domain-control challenges, Google Workspace authentication, wallet authentication, paid enrollment, and company email requests are different capabilities. Do not describe a DNS TXT check or an email delivery as independent proof of a company's legal identity or endorsement.

## Operational acceptance checklist

- [ ] Supabase project and three database roles exist.
- [ ] GitHub migration secrets exist and are not exposed in logs.
- [ ] Manual migration workflow succeeds and the schema reaches version 19.
- [ ] Render Blueprint plan shows exactly one Free web service and no paid resources.
- [ ] Render service deploy reaches `live`.
- [ ] `GET /readyz` returns HTTP 200 with `status=ready` and `database=true`.
- [ ] GitHub health workflow succeeds against the deployed HTTPS origin.
- [ ] Public site remains in fail-closed mode until all authentication and DNS verification checks are completed.
