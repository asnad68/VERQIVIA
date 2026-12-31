# VERQIVIA Cloudflare Recovery Validation

Last reviewed: 1 January 2027

## What runs automatically

After a successful Build encrypted VERQIVIA Cloudflare configuration backup workflow run on main, the Validate encrypted VERQIVIA Cloudflare recovery artifact workflow:

1. downloads the encrypted configuration artifact from that exact backup run;
2. validates the encrypted payload checksum and manifest;
3. decrypts only into a temporary, permission-restricted runner directory;
4. validates the expected zone and Worker names, DNS inventory, active deployment references, Worker-version metadata and binding inventory;
5. rejects unexpected top-level fields and disallowed secret-bearing field names;
6. writes only aggregate counts and a sanitized report to the job summary/artifact; and
7. removes the decrypted file and temporary workspace.

The workflow uses the separately stored VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE. It does not print that value, upload plaintext configuration, or call any Cloudflare write API.

## What this proves

A successful run is evidence that the current encrypted artifact is readable with the separately configured passphrase, its checksum is valid, and the allow-listed recovery metadata is structurally consistent. In particular, deployment version references must resolve to entries in the version inventory.

## What it does not prove

**This validation is not a full Cloudflare restore.** It does not create or alter a Cloudflare Worker, D1 database, DNS record, or route. It cannot prove that every provider resource can be reconstructed. The current backup intentionally omits Worker source modules and secret values; Worker source is preserved in Git, while secrets, Resend settings, GitHub settings, Pages/custom-domain settings and registrar access must be recovered separately.

A true remote reconstruction test must use an isolated non-production environment, synthetic secrets, a dedicated temporary Worker and test database, and a reviewed write-capable token scoped to that test environment. It must not update live DNS, use production D1 as a restore target, or expose real secret values. Do not add write permissions to CLOUDFLARE_BACKUP_API_TOKEN; it is deliberately read-only.

## Operator-owned tasks that remain

- Download the encrypted artifact and checksum to access-controlled storage outside GitHub before the artifact expires.
- Keep the decryption passphrase recoverable separately from the artifact.
- When a separate staging zone/account is available and its scope and cost are acceptable, execute and record a real remote reconstruction drill.
- Re-provision each operational secret through its provider's secret manager and test rotation/revocation.
- Record the final restoration timing and any manual steps in the recovery runbook.

Until those tasks have evidence, P-02 remains open and public statements must not claim full Cloudflare recoverability.
