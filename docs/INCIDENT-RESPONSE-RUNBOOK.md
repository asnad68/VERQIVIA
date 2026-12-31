# VERQIVIA Incident Response Runbook

Last reviewed: 1 January 2027

## Status and scope

This is an operational checklist for the current repository and controlled prototype. It is not a 24/7 managed security service, an SLA, or evidence of an independent audit. The repository owner is the current response coordinator; a backup operator and an external escalation contact have not yet been appointed.

## 1. Triage

1. Record the time (UTC), affected component, observable symptom, relevant GitHub Actions run/alert URL, and first known impact.
2. Preserve relevant logs and run IDs. Do not copy access tokens, OTPs, private keys, full secret values, or confidential customer data into an issue or chat.
3. Decide whether the issue is availability, suspected credential exposure, unauthorized access, integrity/data loss, privacy incident, or dependency/code vulnerability.
4. For suspected compromise, prioritize containment over keeping the demo online.

## 2. Suspected credential or secret exposure

1. Revoke or rotate the exposed credential through its provider immediately; do not merely delete the latest repository line. Assume a committed token may remain in Git history, caches, logs or artifacts.
2. Review provider access/activity logs where available and check for unexpected deployments, DNS changes, Worker bindings and repository Actions runs.
3. Replace the related GitHub Actions secret and Worker secret through the provider-supported secret manager. Never disclose the replacement value in an issue or chat.
4. Re-run secret scanning and review alerts. If the exposure might affect personal data, confidential organization records or legal obligations, involve qualified counsel before making external notifications.
5. Record only the credential name, provider, approximate exposure window, revocation/rotation timestamps and verification result—not the secret value.

## 3. Suspected dependency or code vulnerability

1. Keep the report private using GitHub's private vulnerability reporting route or the repository Security Advisories feature.
2. Capture the affected package/version, advisory/CVE, reachable code path, impact hypothesis and test evidence.
3. Create a focused branch and Pull Request. Do not dismiss an alert just to make the dashboard green.
4. Run all required main checks: test, postgres, container, CodeQL (javascript-typescript) and CodeQL (python).
5. Merge only after the required checks pass, then verify the dependency graph and alert state.
6. Publish remediation details only after the maintainer has assessed disclosure timing and impact.

## 4. Service outage or unexpected behavior

1. Use the most recent successful VERQIVIA Free Backend Health workflow run and the current readiness endpoint to separate a service failure from an alerting failure.
2. Check Cloudflare Worker deployment history, readiness response, D1 binding status and recent repository commits.
3. Roll back only after the change and target version have been identified and the rollback scope is understood. Do not change DNS or deploy to production as an experiment.
4. Confirm recovery with /readyz, the synthetic identity/profile checks and the relevant application test.
5. Keep an incident record with start/end timestamps, user impact, containment, cause, recovery evidence and follow-up owner.

## 5. Data integrity or restore event

1. Do not restore over the current production D1 database.
2. Retrieve a recent encrypted D1 backup, checksum and manifest from independent storage, with the passphrase recovered through a separate channel.
3. Run the established isolated D1 restore drill first and require integrity, row/schema and cleanup checks to pass.
4. For Cloudflare configuration, run the Cloudflare recovery input validation workflow and inspect its sanitized report. This validates the encrypted artifact and metadata but is not a full remote restore. A separate non-production Cloudflare reconstruction test remains open.
5. Re-provision missing provider secrets separately and rotate credentials that may have been exposed.
6. Record actual restore timing before assigning any RPO/RTO targets.

## 6. Privacy incident

1. Limit further access and preserve minimum necessary evidence.
2. Identify the data categories, affected people, systems, processors and likely time window without copying personal data into public GitHub issues.
3. Engage the responsible legal entity/controller and qualified counsel; reportability and deadlines depend on jurisdiction and facts.
4. Do not promise that data was deleted from backups until backup retention and expiry have been verified.

## 7. Alert-path validation

The six-hour health check is periodic monitoring, not 24/7 incident response. The health workflow includes an opt-in manual synthetic-failure mode that fails before making any production Worker request, creates a clearly labelled synthetic issue, and should be followed by a successful health check that closes it. This mode is not considered tested until an operator records both run URLs and confirms the synthetic issue was closed.

### Running the synthetic alert-path drill

1. Open [VERQIVIA Free Backend Health](../.github/workflows/free-backend-health.yml) under GitHub Actions and select **Run workflow** on `main`.
2. Set `simulate_failure` to **true** and start the run. This test deliberately fails before making any request to the production Worker; it should create an issue titled `VERQIVIA monitoring recovery drill (synthetic)`.
3. Confirm the issue was created and contains the failed run URL, without any secret values.
4. Run the same workflow again with `simulate_failure` **false**. Confirm the health check succeeds and closes the synthetic issue.
5. Record both run URLs and the issue number in the operations log. If issue creation or auto-close fails, keep the monitoring gate open and investigate.

The workflow currently runs every six hours; this is periodic monitoring and not 24/7 staffed incident response.

## 8. Open operational decisions

- Name a second recovery operator and set an escalation contact.
- Approve privacy-controller details, data inventory, retention and deletion schedule with qualified advice.
- Download encrypted D1, source and Cloudflare artifacts outside GitHub and test passphrase recovery separately.
- Arrange an independent scoped security assessment and remediation retest.
- Define response windows and service expectations only after operational evidence and a support owner exist.
