# Security Policy

## Scope

VERQIVIA is an experimental research project. It is not currently a production identity, financial, legal, or security authority.

## Reporting

Do not publish sensitive vulnerability details in public issues or discussions.

GitHub private vulnerability reporting is enabled for this repository (owner-verified on 1 January 2027). To submit a report, open the repository's Security tab and use the private vulnerability reporting option. Include the affected component/version, impact, reproduction evidence and a safe contact method. Do not include live credentials or confidential user data in a public report.

The repository owner currently coordinates response. No public response-time commitment or managed security-response SLA is offered. Reports may require triage, reproduction, remediation and coordinated disclosure before details are published.

## Private vulnerability reporting

Private reporting is a safer initial channel, not a guarantee that a submitted report is valid or that a fix is immediately available. Avoid sending exploitable details through public issues, discussions, email threads or chat. If a credential is exposed, revoke or rotate it through the provider and verify that the old credential no longer works; deleting a file alone is not enough.

## Security principles

The project follows these design goals:

- least privilege
- minimal data collection
- secret separation
- credential revocation
- key rotation
- auditability
- rate limiting
- abuse prevention
- dependency and supply-chain awareness

Never commit passwords, API keys, private keys, access tokens, or other secrets to this repository.


## Persistence safeguards

The durable reference storage layer is designed around historical integrity:

- identity revisions are append-only
- Evidence, Verification Events and Procedure versions are immutable
- write paths use transactions and referential checks
- stored payloads receive deterministic SHA-256 hashes
- the audit log is append-only

Local database files, backups and production credentials must never be committed to the repository.

Production deployment still requires managed secret storage, encrypted backups retained outside GitHub, access control, network protection, centralized audit logging, repeated restore testing, tested incident response and an approved data-retention/deletion policy. CodeQL and dependency automation do not replace an independent security assessment.
