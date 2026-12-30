# VERQIVIA — Security Readiness Review

Review date: 30 December 2026  
Review scope: repository, CI and recovery workflows only. This is not an independent audit.

## Current evidence

| Area | State | Evidence |
|---|---|---|
| Encrypted D1 backup | Passed | [Run #52391760390](https://github.com/asnad68/VERQIVIA/actions/runs/52391760390) |
| Isolated D1 restore | Passed | [Run #52781391176](https://github.com/asnad68/VERQIVIA/actions/runs/52781391176); 19 tables, 32 rows, 39 schema objects checked; temporary database removed |
| Main CI | Passed | [Run #52786843490](https://github.com/asnad68/VERQIVIA/actions/runs/52786843490) |
| CodeQL | Passed | [Run #52786843548](https://github.com/asnad68/VERQIVIA/actions/runs/52786843548) |
| Dependency update automation | Configured | Dependabot weekly for GitHub Actions, Python, npm and Docker |
| Source archive | Implemented | Source snapshot and Git bundle; GitHub artifact retention is 90 days |
| Secret separation | Documented | See [Secret Inventory](SECRET-INVENTORY.md); actual values are not readable through repository contents and were not inspected |

## Open blockers

1. **Cloudflare configuration backup:** last recorded run [#51653507134](https://github.com/asnad68/VERQIVIA/actions/runs/51653507134) failed with HTTP 403 while listing DNS records. No successful encrypted Cloudflare configuration artifact is verified. Required read-only permission scopes are documented in the Recovery Runbook. PR #75 replaces the old deprecated Worker settings endpoint with Cloudflare's current GA deployment and version read APIs, with value-bearing fields excluded; that code change still needs CI and a successful live run.
2. **Independent storage:** GitHub Actions artifacts expire after 90 days. An operator-controlled backup outside GitHub must hold the encrypted D1 archive, successful Cloudflare configuration archive, and source archive. The decryption phrase must be stored separately. Independent long-term storage and a human-operated restore using that copy are not yet proven.
3. **Branch governance:** the repository Rulesets endpoint returned an empty list. The branch-protection API could not be read by the connected integration; the existing setup note records `main` as unprotected at the last owner-side check. The owner must configure and verify the recommended main-branch rule.
4. **Vulnerability reporting and repository scanning:** private reporting, secret scanning and push protection are not verified as active. Check repository Security settings and enable available controls.
5. **Independent security review:** no third-party penetration test, remediation register or retest evidence is available.
6. **Privacy and retention:** responsible legal entity, data map, processing purposes, provider locations, retention periods and tested deletion/backup expiry remain open.
7. **Monitoring:** the health workflow runs every six hours and issues/clears an issue-based alert. This is not 24/7 monitoring; deliberate failure-path testing and a named response owner remain open.
8. **Enterprise identity:** OIDC/SSO is not configured. Domain and mailbox control do not independently establish legal-entity status or representative authority.
9. **Cryptography:** the current production proof profile remains Ed25519. The ML-DSA profile is experimental and not integrated end-to-end. Do not claim whole-platform post-quantum security.

## Minimum exit criteria

- Successful encrypted D1 and Cloudflare configuration backups stored outside GitHub with verified checksums and separate recovery of the passphrase.
- A non-production reconstruction exercise for DNS, Worker settings and routes.
- Enforced main-branch pull-request and status-check rules.
- Verified private vulnerability reporting and available secret-scanning protections.
- Independent scoped security review, remediation and retest.
- Approved privacy, retention and deletion arrangements with end-to-end test evidence.
- Tested incident/alert/recovery workflow and named operational owner.
- Tested enterprise authentication, organization membership enforcement and account recovery.
- A bounded, voluntary real-organization pilot with consent and human authority review.

## Release boundary

Until these criteria are evidenced, keep the public demo synthetic and limit real-organization activity to controlled tests. Do not describe VERQIVIA as independently audited or generally enterprise-production-ready.
