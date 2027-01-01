# VERQIVIA Recovery Runbook

Last reviewed: 2027-01-01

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

## Cloudflare configuration backup: export and input validation passed; first reconstruction attempt failed safely; retry pending

The latest encrypted configuration export passed on 1 January 2027: [workflow run #53041225664](https://github.com/asnad68/VERQIVIA/actions/runs/53041225664). Artifact: VERQIVIA-Cloudflare-config-encrypted-backup.

- GitHub artifact ID: 18361500772
- Artifact ZIP SHA-256: 1279d4c6b5d136b0127328f4fff7f7e1cd1fc9a3f79f44d80977c4d0060d6a6e
- Created: 31 December 2026 UTC
- Expires: 31 March 2027 (90-day retention)
- Run result: Cloudflare read endpoints passed; encrypted output was decrypted and compared to the source configuration; checksum verification and artifact upload passed.

The export contains sanitized verqivia.ir zone metadata, DNS records, active verqivia-company-review Worker deployment/version metadata, an allow-listed binding inventory, variable names, and Worker routes. It excludes Worker source modules, API tokens, secret values, plain-text environment values, JWTs and private keys. It does not export Resend dashboard settings, GitHub repository settings, registrar credentials or Pages/custom-domain settings.

### Recovery input validation — passed

The automatic [Validate encrypted VERQIVIA Cloudflare recovery artifact](https://github.com/asnad68/VERQIVIA/actions/runs/53041252124) run passed on 1 January 2027 against the exact backup artifact above.

- Validation run ID: 53041252124
- Sanitized report artifact: 18361216575
- Report SHA-256: b58faddb3935582db2dd5ad52dc0c0924ad849b3729c7c4f76b4ae7f0f17bf9c
- Report expires: 31 March 2027
- Result: checksum, manifest, authenticated decryption, and allow-listed metadata validation passed.
- Sanitized counts: 9 DNS records, 1 active Worker version, 11 bindings, 0 Worker routes.
- Cloudflare writes: none.

The validator decrypts only into an ephemeral runner directory and uploads only the count-based sanitized report. It deletes the decrypted file and does not place DNS contents or plaintext configuration in artifacts or workflow summaries.

### First reconstruction attempt — failed safely; path fix now merged

The manual drill [run #53130245644](https://github.com/asnad68/VERQIVIA/actions/runs/53130245644) validated and decrypted the saved backup, then failed at `wrangler d1 migrations apply`: the generated Wrangler config was placed under `$RUNNER_TEMP`, causing its repository-relative migration path to point to a directory that did not exist there. The sanitized report artifact [#18397143420](https://github.com/asnad68/VERQIVIA/actions/runs/53130245644/artifacts/18397143420) records `cleanup_status: passed`, `database_cleanup_status: deleted`, and `worker_cleanup_status: not_created_or_already_deleted`. Production Worker, D1, DNS and routes were not modified. [PR #87](https://github.com/asnad68/VERQIVIA/pull/87) fixes the config-file location and has been merged to `main`; post-merge test and security workflows passed. **Do not mark reconstruction complete until the manual drill is rerun and reports successful readiness/CORS and cleanup.**

**This is not a full Cloudflare restore.** It proves that the current encrypted recovery input can be decrypted and that its non-secret metadata is internally consistent. It does not recreate a Worker, D1 database, DNS record or route, and it does not prove that omitted provider-specific settings or secrets can be recovered.

### Recovery steps

1. Open the [latest successful backup run #53041225664](https://github.com/asnad68/VERQIVIA/actions/runs/53041225664) and download artifact VERQIVIA-Cloudflare-config-encrypted-backup (artifact ID 18361500772).
2. Keep the encrypted payload, checksum and manifest together. Verify the downloaded artifact checksum against 1279d4c6b5d136b0127328f4fff7f7e1cd1fc9a3f79f44d80977c4d0060d6a6e.
3. Store a copy in owner-controlled, access-restricted storage outside GitHub Actions retention. The artifact expires on 31 March 2027.
4. Keep VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE recoverable through a separate secure channel; never put the passphrase in the artifact or repository.
5. Decrypt only on a trusted machine following docs/CLOUDFLARE-CONFIG-BACKUP-FA.md. Do not commit or upload the plaintext JSON.
6. When a separate non-production Cloudflare environment and scope-approved write token are available, conduct a real reconstruction drill there. Do not point live DNS or overwrite the live Worker as part of the test.
7. Re-provision secrets manually through the relevant provider secret managers. This archive deliberately does not contain secret values.

The configuration export workflow is read-only and runs manually or when its logic/validator changes on main. The reconstruction workflow is manually dispatched and uses write access only to create/delete its uniquely named temporary resources. Full recovery remains open until the encrypted artifact is stored independently and a second separate-resource reconstruction test passes.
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


## Verified D1 backup artifact metadata (30 December 2026)

The encrypted D1 backup used by the passing restore drill was produced by run [#52391760390](https://github.com/asnad68/VERQIVIA/actions/runs/52391760390).

- GitHub artifact ID: `18089389907`
- Artifact name: `VERQIVIA-D1-encrypted-backup`
- GitHub artifact ZIP SHA-256: `a0b33f1ebea31b072263687e6fd3c0574973a6df1c4ccb54619cd829e01ebd3e`
- Encrypted payload SHA-256 (from the artifact manifest): `b4227d855b59b97272e54c1c93b4bfe2fd9026aa869c8d026cb6146a75a517ea`
- Restore report artifact ID: `18254362853`
- Restore report ZIP SHA-256: `58872838ba983f5d26e3ef58959b06099595fb891136f60f97e58ebae8873421`
- Restore drill: [run #52781391176](https://github.com/asnad68/VERQIVIA/actions/runs/52781391176), completed successfully; 19 tables, 32 rows and 39 schema objects matched; temporary database cleanup succeeded.
- GitHub Actions artifact retention is 90 days. The source copy must be downloaded and stored separately before expiry.

These digests identify the exact downloaded archives and payload. Recompute the checksum after each download; never use the manifest alone as proof that a future file is intact.

## Cloudflare backup token: least-privilege permission matrix

The configuration-export workflow calls the following read endpoints. The dedicated token should contain only:

| Policy scope | Resource scope | Permission | Used for |
|---|---|---|---|
| Zone policy | Only zone `verqivia.ir` | `Zone Read` | Find and read the selected zone |
| Zone policy | Only zone `verqivia.ir` | `DNS Read` | List DNS records |
| Zone policy | Only zone `verqivia.ir` | `Workers Routes Read` | List routes attached to the zone |
| Account policy | Only the Cloudflare account hosting the Worker | `Workers Scripts Read` | Read Worker script settings metadata |

Do **not** add `DNS Write`, `Workers Routes Write`, `Workers Scripts Write`, `Zone Edit`, or broad account-wide write access for a backup job. Keep `CLOUDFLARE_BACKUP_API_TOKEN` separate from `CLOUDFLARE_API_TOKEN`, which is used by deployment and D1 operations. Cloudflare identifies DNS as a Zone permission and Workers Scripts Read as an Account permission; the exact scope categories are documented in its [permission reference](https://developers.cloudflare.com/fundamentals/api/reference/permissions/).

The configuration workflow has been updated in PR #75 to use Cloudflare's current **Generally Available** Worker APIs rather than the deprecated script-settings endpoint:

- `GET /accounts/{account_id}/workers/scripts/{script_name}/deployments` to capture the latest deployment actively serving traffic. Cloudflare states that the first deployment in the list is the active deployment ([API reference](https://developers.cloudflare.com/api/workers/deployments/methods/list/)).
- `GET /accounts/{account_id}/workers/workers/{worker_id}/versions/{version_id}` for each version referenced by that active deployment ([API reference](https://developers.cloudflare.com/api/workers/versions/methods/get/)). The Worker name can be used as `worker_id`.

The export keeps only a strict allow-list of operational metadata, binding names/types and resource identifiers. It does not keep `env`, `modules`, `text`, `json`, `key_base64`, `key_jwk`, JWTs or other value-bearing fields. The updated workflow's CI check rejects the old deprecated endpoint and checks for these exclusions. This is a code-level improvement; it is not yet a successful live Cloudflare export.

After configuring the token, update only the GitHub Actions secret `CLOUDFLARE_BACKUP_API_TOKEN`, run the [configuration backup workflow](https://github.com/asnad68/VERQIVIA/actions/workflows/cloudflare-config-encrypted-backup.yml), and confirm every endpoint passes before accepting its artifact.

## Independent source and recovery archive

The [source recovery workflow](https://github.com/asnad68/VERQIVIA/actions/workflows/source-recovery-backup.yml) creates a source snapshot and Git bundle. Its artifact is named `verqivia-complete-recovery-backup` and currently has 90-day GitHub retention. It does not contain live D1 records, Cloudflare DNS or provider secret values. Store it separately from both database and configuration archives. The workflow now triggers when source, tests, deployment workflows, schemas, docs or security files change.


## Security and operator records

- Maintain the non-secret credential-name register in [Secret Inventory](SECRET-INVENTORY.md). Do not add any credential values to it.
- Track the remaining security and enterprise-readiness blockers in [Security Readiness Report](SECURITY-READINESS-REPORT.md) and [Production Completion Roadmap](PRODUCTION-COMPLETION-ROADMAP.md).
- Repository-level protection settings and private vulnerability reporting require owner-side verification in GitHub Settings. The existence of setup documentation is not proof that those settings are active.
