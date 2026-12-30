# VERQIVIA — Secret Inventory (Names Only)

Last reviewed: 30 December 2026.

This file records configuration names and purposes only. It must never contain secret values, API keys, passwords, private keys, database connection strings, one-time codes, or recovery codes. A name appearing here does not prove that the corresponding repository secret exists or is valid.

| GitHub Actions secret name | Workflows | Purpose / recovery note |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | D1 backup, D1 restore drill, Worker deploy | Operational Cloudflare access for D1 and deployment. Keep separate from the backup-export token. |
| `CLOUDFLARE_BACKUP_API_TOKEN` | Cloudflare config backup | Dedicated read-only export token. Scope it only to the project zone/account and the API read permissions in the recovery runbook. |
| `CLOUDFLARE_ACCOUNT_ID` | D1, config backup, Worker deploy | Account identifier, not an authentication credential. Confirm the account during recovery. |
| `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE` | D1/config backup and restore | Required to decrypt backup files. Keep a protected copy separate from the encrypted archives. Never place the value in Git. |
| `NOTHING_COMPANY_REVIEW_ADMIN_TOKEN` | Worker deploy | Server-side administration credential. Recreate/rotate through trusted provider controls. |
| `NOTHING_COMPANY_REVIEW_SECRET` | Worker deploy | Challenge/session security secret. Keep distinct from the admin credential. |
| `RESEND_API_KEY` | Worker deploy | Email-provider key. If absent, email delivery remains unavailable and the provider smoke test is skipped. |
| `NOTHING_EMAIL_TEST_RECIPIENT` | Worker deploy | Controlled QA mailbox/simulator destination; not an authentication credential. |
| `NOTHING_POSTGRES_APP_DSN` | PostgreSQL migration workflow | Optional/legacy runtime connection for the separate PostgreSQL path. Retain until its owner confirms it is unused. |
| `NOTHING_POSTGRES_MIGRATOR_DSN` | PostgreSQL migration workflow | Optional/legacy migration connection. Must differ from the runtime DSN and be used only for deliberate migrations. |

## Operating rules

1. Check secret *names* in GitHub Settings → Secrets and variables → Actions. GitHub does not return stored values through repository contents.
2. Never paste values into ChatGPT, issues, pull requests, logs, or source files.
3. Revoke a compromised provider credential before replacing its GitHub Actions value.
4. Keep the backup decryption phrase in a separate protected vault from the encrypted backup files. Test access to it before depending on an archive.
5. Update this inventory whenever a workflow adds or removes a `secrets.*` reference.
6. Do not delete the PostgreSQL DSNs until the owner confirms the separate migration path is retired and its data has been preserved.
