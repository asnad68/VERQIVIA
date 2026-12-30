# VERQIVIA Recovery Runbook

Last reviewed: 2026-12-30

This runbook records the tested recovery path and the remaining recovery gaps. It is not a claim that every external service can already be recreated automatically.

## Current verified evidence

- The isolated D1 restore drill passed in GitHub Actions run [52781391176](https://github.com/asnad68/VERQIVIA/actions/runs/52781391176).
- The encrypted D1 artifact passed checksum verification, authenticated decryption, local SQLite integrity and foreign-key checks.
- The restore drill imported the SQL into a temporary D1 and matched the restored schema and per-table row counts (19 tables, 32 rows, 39 schema objects); canonical synthetic identity/proof checks passed.
- The temporary recovery database was deleted after validation.
- The drill is evidence for D1 backup recoverability only. It does not prove complete Cloudflare, DNS, email-provider, domain-registrar, or credential recovery.

## Backups that must be kept

1. **Encrypted D1 data backup** — GitHub Actions workflow: [Build encrypted VERQIVIA D1 backup](https://github.com/asnad68/VERQIVIA/actions/workflows/d1-encrypted-backup.yml). Its artifact is named `VERQIVIA-D1-encrypted-backup`.
2. **Encrypted Cloudflare configuration backup** — workflow: [Build encrypted VERQIVIA Cloudflare configuration backup](https://github.com/asnad68/VERQIVIA/actions/workflows/cloudflare-config-encrypted-backup.yml). Its artifact is named `VERQIVIA-Cloudflare-config-encrypted-backup`. This remains dependent on the dedicated read-only token and a successful run.
3. **Source code and deployment definitions** — the GitHub repository `asnad68/VERQIVIA`, including migrations, Worker source, workflows, and documentation.
4. **Decryption passphrase** — GitHub Actions secret `VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE`. Keep a secure offline copy separate from the backup files. It is never contained in the encrypted artifact.
5. **Operational secrets and account access** — recover through the relevant provider's account controls. They are intentionally not exported in configuration backups.

GitHub Actions artifacts expire (the current workflows set 90-day retention). Download successful encrypted artifacts and store them in at least one separate, access-controlled location. Do not rely on GitHub artifact retention as the only long-term copy. Do not commit decrypted SQL, JSON configuration, API tokens, signing keys, or secret values.

## D1 recovery: tested procedure

1. Open the D1 backup workflow link above and run it manually on `main`.
2. Confirm every step succeeds and that the artifact `VERQIVIA-D1-encrypted-backup` is uploaded.
3. Download the artifact. Keep the encrypted file, checksum, and manifest together.
4. In the workflow run details, note the successful backup run ID.
5. Open the [isolated D1 restore drill](https://github.com/asnad68/VERQIVIA/actions/workflows/d1-restore-drill.yml), select **Run workflow**, and enter that successful backup run ID.
6. Confirm the restore drill run is successful. Inspect its artifact named `VERQIVIA-D1-restore-drill-report-<run-id>`; require `status: passed` and `cleanup: deleted`.
7. Keep the report with the encrypted backup as evidence.

The drill creates and deletes a uniquely named temporary database. It is designed not to import into the live source database. Do not manually change the production D1 database ID or run destructive database commands as part of this test.

## Cloudflare configuration backup: outstanding gate

The configuration workflow exports sanitized metadata for the `verqivia.ir` zone, DNS records, Worker settings metadata, binding inventory, variable names, and Worker routes. It deliberately excludes secret values and private keys.

1. Ensure the repository secret `CLOUDFLARE_BACKUP_API_TOKEN` exists and is a dedicated read-only token.
2. The workflow reports the exact endpoint category and permission scope when an API request fails. If it reports HTTP 403, adjust only the documented read permission for that endpoint; do not grant write permissions as a workaround.
3. Run the workflow manually and require a successful run plus the artifact `VERQIVIA-Cloudflare-config-encrypted-backup`.
4. Download the encrypted configuration, checksum, and manifest; verify the checksum and keep them with the D1 backup.
5. Do not mark full infrastructure recovery as complete until a restore/reconstruction exercise confirms DNS, Worker route/configuration, and the public endpoints.

A configuration backup is not a one-click restore script. Review exported values and apply changes carefully; incorrect DNS or Worker routes can interrupt the live site.

## What must be recovered separately

- GitHub account access, repository settings, branch protection, Actions secrets, and workflow permissions.
- Cloudflare account access, Worker deployment, D1 binding/migrations, and secret values such as the review/admin tokens.
- Domain registrar access and DNS delegation for `verqivia.ir`.
- Resend account access, sending-domain status, API key, and verified DNS records.
- Any external signing/private keys and any future identity keys. Never place private keys in the public repository or the non-secret configuration archive.

The configuration archive does not include these secret values by design. Recreate or rotate them through the provider dashboards and update repository/Worker secrets securely.

## Release and security limitations

- The D1 recovery test is automated evidence, not an independent security audit or penetration test.
- Production privacy/retention/deletion obligations, incident response, alerting, and operational ownership still require explicit review and documented procedures.
- VERQIVIA must not describe itself as government certification or claim independently audited production security.
- Until a real organization completes a bounded pilot, product-market fit and commercial readiness remain unproven.

## Recovery acceptance checklist

- [ ] A recent successful encrypted D1 backup is downloaded outside GitHub.
- [ ] Its SHA-256 checksum and manifest are retained.
- [ ] The D1 restore drill passes against that backup and confirms temporary-database deletion.
- [ ] A recent encrypted Cloudflare configuration backup is downloaded outside GitHub.
- [ ] The decryption passphrase is recoverable separately from the backup.
- [ ] Provider account access and secret rotation procedures are documented without storing secret values in this repository.
- [ ] A human operator has successfully followed the runbook on a separate environment.
