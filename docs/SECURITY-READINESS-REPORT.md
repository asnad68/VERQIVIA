# VERQIVIA — Security Readiness Review

Review date: 1 January 2027  
Scope: repository controls, CI and recovery workflows. This is not an independent audit.

## Verified evidence

| Area | Current state | Evidence / limitation |
|---|---|---|
| Encrypted D1 backup and isolated restore | Passed | D1 restore drill [run #52781391176](https://github.com/asnad68/VERQIVIA/actions/runs/52781391176); 19 tables, 32 rows, 39 schema objects checked and temporary database cleanup succeeded. Off-platform custody and repeatability still need owner-side evidence. |
| Encrypted Cloudflare configuration export | Passed | [Run #52933172941](https://github.com/asnad68/VERQIVIA/actions/runs/52933172941), artifact #18316685936; checksum and encrypt/decrypt comparison passed. Artifact expires 31 March 2027. |
| Cloudflare recovery input validation | Passed | [Run #53041252124](https://github.com/asnad68/VERQIVIA/actions/runs/53041252124) validated backup artifact #18361500772, checksum/manifest, authenticated decryption and metadata consistency; report artifact #18361216575 expires 31 March 2027. The sanitized report counted 9 DNS records, 1 Worker version, 11 bindings and 0 routes. No Cloudflare writes were issued. This is not a full remote restore. See [Cloudflare Recovery Validation](CLOUDFLARE-RECOVERY-VALIDATION.md). |
| Dependency remediation | Passed CI | PR [#79](https://github.com/asnad68/VERQIVIA/pull/79) upgraded dnspython to 2.9.2 in production and development requirements. Required pre-merge checks passed; post-merge checks including container and dependency graph update also passed. The Dependabot dashboard still needs an owner-side confirmation that all four historical alerts have closed. |
| Main branch protection | Verified active | Owner confirmed the rule in GitHub settings; the branch API reports protected=true and requires test, postgres, container, CodeQL (javascript-typescript) and CodeQL (python). Pull Request requirement, branch up-to-date requirement and no-bypass control were enabled; force pushes and branch deletion are not allowed by the rule. |
| Private vulnerability reporting | Enabled | Owner verified Enabled in repository Security settings on 1 January 2027. Sensitive reports should use the private reporting route. |
| Secret scanning and push protection | Enabled; no unresolved secret alerts reported | Owner saw “No secrets found” on the repository secret-scanning page; Push protection was On. This does not prove that every historical or unrecognized secret has been found. |
| Dependency scanning | Enabled | Dependency graph, Dependabot alerts, Dependabot security updates and Malware alerts were shown as On. Weekly updates are configured for GitHub Actions, Python, npm and Docker. |
| Code scanning | Enabled | CodeQL Advanced setup is enabled and recent JavaScript/TypeScript and Python scans passed. This is not a substitute for penetration testing. |
| Isolated Cloudflare reconstruction | Prepared, not run | Manual workflow `cloudflare-reconstruction-drill.yml` is designed to validate a selected encrypted backup and create/delete a temporary workers.dev Worker + D1 with synthetic secrets. No resources were created by adding the workflow. The actual run and cleanup report are still required; it is not a production DNS/zone restore. |
| Monitoring and incident response | Partially implemented | A six-hour health workflow checks readiness and a synthetic profile. A manual synthetic-failure mode has been added to exercise the issue creation/recovery-close path without calling the production Worker; this is not complete until an operator runs it and records both run URLs. |
| Privacy and retention | Open | A technical data-map/retention register is drafted. Controller identity, lawful basis, provider/subprocessor locations, approved periods and tested deletion remain legal/owner decisions. |
| Independent security assessment | Not started | No independent penetration-test report, remediation register and retest evidence are available. |
| External recovery custody and Cloudflare reconstruction | Open | Off-platform backup storage, separate passphrase recovery and a true non-production Cloudflare resource reconstruction are not yet proven. |
| OIDC/SSO, domain verification and real-organization pilot | Open | These are separate implementation/operational gates. No paying customer or completed real-organization pilot is evidenced. |
| Post-quantum migration | Incomplete | The current production proof profile remains Ed25519; the ML-DSA profile is experimental and not integrated end to end. Do not claim post-quantum readiness. |

## Security boundary

A clean secret-scanning screen, passing CI, CodeQL, dependency alerts, or an encrypted backup is evidence for those specific controls only. None proves that VERQIVIA is independently audited or generally enterprise-production-ready.

## Required next steps

1. Confirm the Dependabot alert list after the 2.9.2 upgrade and do not dismiss alerts manually merely to clear the dashboard.
2. Run the isolated Cloudflare reconstruction workflow from protected `main`, verify the temporary Worker and D1 are deleted, and keep the sanitized report. This validates only Worker/D1 recovery inputs and runtime binding, not DNS/zone reconstruction.
2. Plan a real remote reconstruction only in an isolated non-production environment with synthetic secrets and approved scope; the successful input-validation run did not create or alter Cloudflare resources.
3. Store encrypted D1, source and Cloudflare artifacts outside GitHub retention; keep the passphrase separate.
4. Run the opt-in synthetic monitoring failure mode, then verify a later successful health run closes the synthetic incident.
5. Run the synthetic monitoring failure/recovery drill and record both run URLs plus the closed synthetic issue.
6. Obtain an independent scoped security assessment and retest material findings.
6. Approve the data controller, privacy notice, provider inventory, retention/deletion process and incident escalation owner before accepting confidential organization data.
7. Keep demos synthetic until the relevant gates are closed.

## Release boundary

Until the open items above are evidenced, describe VERQIVIA as a working technical prototype with controlled-pilot components. Do not describe it as independently audited, legally certified, generally enterprise-production-ready, or post-quantum secure.
