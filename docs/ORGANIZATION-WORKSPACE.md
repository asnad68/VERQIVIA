# VERQIVIA Organization Workspace

**Implementation status:** organization self-service routes, D1 schema, and browser workspace implemented. The current Worker deployment must pass its live organization-boundary smoke checks before treating the flow as operational for an external organization.

## Entry point

Public workspace: `https://verqivia.ir/organization.html`

API origin: `https://verqivia-company-review.asnad-jajarm.workers.dev`

The workspace uses the existing Cloudflare Worker and D1 database. It does not create a paid Render service or a separate server. The server-side feature flag is `NOTHING_ORG_SELF_SERVICE_ENABLED`; company-review invitations remain independently disabled by `NOTHING_COMPANY_REVIEW_ENABLED=false`.

## Registration flow

1. An organization supplies its name, registered domain, owner display name and an email address at that exact domain. Public email providers (for example Gmail, Outlook and Yahoo) cannot be used as the organization's primary domain.
2. VERQIVIA creates a random DNS challenge and displays a TXT record at `_verqivia-ownership.<domain>`. The challenge expires after 24 hours.
3. The owner publishes the exact TXT value in the domain's DNS zone. The Worker resolves TXT through Cloudflare DNS-over-HTTPS and compares the complete challenge value.
4. Only after the DNS value matches does VERQIVIA send an eight-digit one-time code to the same-domain owner email address. The code expires after 10 minutes, can be attempted at most five times, and is rate-limited with a cooldown.
5. The code is consumed once. Registration creates an organization row, a first OWNER user, a canonical `NTH-XXXXXX` identity, a domain-control evidence record, a verification event and an initial audit record.

A domain-control claim is published as `SOURCE-VERIFIED` with an explicit narrow scope. It means only that the expected DNS TXT challenge was present at the checked time. Its freshness window is 30 days. It does not prove that the registrant is the legal entity, trademark owner or an authorized representative.

Mailbox verification proves access to that mailbox only. It does not verify legal status or representative authority.

## Sign-in and sessions

Sign-in uses an eight-digit one-time email code rather than a password. The code is hashed with a server-side pepper, expires after 10 minutes, is single-use, and is subject to attempt and rate limits.

The API returns a random four-hour Bearer session. Only a hash of the token is stored in D1. The browser keeps the raw token in JavaScript memory only; it is not written to localStorage, sessionStorage or cookies. Reloading the page therefore requires another email-code sign-in. Logout revokes the stored session.

This memory-only session choice is deliberate because the public site and the `workers.dev` API use different origins; it avoids depending on third-party cookie behavior. A later custom API subdomain and a carefully reviewed secure-cookie/OIDC design can improve the experience, but are not required for this controlled first release.

## Roles and permissions

| Role | Permissions |
| --- | --- |
| OWNER | Edit organization name/site/description and self-claims; invite/manage team members; inspect organization audit history |
| ADMIN | Edit organization fields and self-claims; invite Editors/Reviewers; manage non-owner members; inspect audit history |
| EDITOR | Edit organization self-claims only |
| REVIEWER | Read the organization profile |

The OWNER role cannot be revoked or demoted through the current endpoints. Ownership transfer requires a separate reviewed process. An ADMIN cannot promote or revoke another ADMIN; only the OWNER can assign administrator access.

Invitations are restricted to addresses at the organization's primary verified domain. Each invitation expires after three days. An invitee must verify mailbox access with a separate one-time code before their membership becomes active.

## Identity editing and audit

The workspace edits the same canonical identity that Verify Web and the public JSON API read. Updates require the current `expected_revision`; a stale update is rejected rather than overwriting another user's change.

Only claims originally marked `SELF-CLAIMED` can be edited or removed by the organization. Every new or edited organization statement remains `SELF-CLAIMED`. All non-self-claimed claims, including the DNS-control claim, are locked against organization editing. A company cannot turn its own statement green merely by editing its profile.

Identity revisions are appended to `verqivia_identity_audit`; membership, invitation, login, logout and profile changes are recorded in `verqivia_org_audit`. Evidence, verification events, procedure versions and proof identifiers remain immutable under the existing identity API rules.

## API routes

### Registration and login
- `POST /v1/organization/registration/start`
- `POST /v1/organization/registration/verify-domain`
- `POST /v1/organization/registration/verify-code`
- `POST /v1/organization/login/start`
- `POST /v1/organization/login/verify`

### Session and profile
- `GET /v1/organization/session`
- `POST /v1/organization/session/logout`
- `GET /v1/organization/profile`
- `POST /v1/organization/profile`

### Team and accountability
- `GET /v1/organization/users`
- `POST /v1/organization/invitations`
- `POST /v1/organization/invitations/accept/start`
- `POST /v1/organization/invitations/accept`
- `POST /v1/organization/users/role`
- `POST /v1/organization/users/revoke`
- `GET /v1/organization/audit`

All organization routes fail closed unless `NOTHING_ORG_SELF_SERVICE_ENABLED=true`. Authenticated routes require a live Bearer session and enforce organization membership, role and expiry on the server. CORS is restricted to the canonical VERQIVIA site origins.

## Boundaries before a broader commercial launch

This is a controlled pilot capability, not a fully audited enterprise identity-management product.

Still required before collecting consequential company data or making stronger trust claims:

- independent security review and penetration testing;
- monitoring, alerts and documented database backup/restore;
- retention, privacy, deletion and incident-response policies;
- ownership transfer and recovery procedure;
- optional SSO/OIDC or passkey sign-in for larger organizations;
- a separate human review for legal-entity status and representative authority;
- explicit lifecycle operations for organization suspension, domain renewal, key rotation and appeal.

Public company invitations and automatic outreach remain disabled. No organization is marked `COMPANY_CONFIRMED` merely because it completes DNS or mailbox verification.
