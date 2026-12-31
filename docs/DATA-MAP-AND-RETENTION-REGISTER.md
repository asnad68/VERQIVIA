# VERQIVIA Data Map and Retention Register

Status: technical inventory draft; not an approved privacy notice or legal retention policy.  
Reviewed: 1 January 2027

## Purpose and limitation

This register identifies data categories visible in the current application schema and operational workflows so the project can make explicit decisions before a real-organization pilot. It does not determine lawful basis, controller identity, international-transfer requirements, or statutory retention periods. Those require an accountable legal entity and jurisdiction-specific review.

Until those decisions and the corresponding controls are approved, keep pilot data synthetic or public-source and do not accept confidential organization documents.

## Data categories and systems

| Category | Examples in the current schema/workflow | Main purpose | Sensitivity / action |
|---|---|---|---|
| Public identity and verification records | Identity JSON, record/profile metadata, evidence records, procedures, verification-event payloads, proof envelopes, issuer registry | Publish and verify scoped identity claims and their history | May include third-party or personal data. Minimize fields and document each evidence source and public basis. |
| Company-review requests | Organization name/domain, recipient email, record URL, claims snapshot/hash, status, expiry timestamps, provider message ID, response and administrator-resolution payloads | Route a scoped confirmation request and preserve its lifecycle | Contains contact details and potentially confidential relationship information. Limit access and retention. |
| Company-review challenges | Hashed request/OTP tokens, OTP expiry, attempt/send counts, reviewer email hash | Verify that a response is associated with the intended recipient | Never store or log clear OTP values. Expiry and attempt limits do not replace an approved retention rule. |
| Organization profile | Organization name/domain, owner email, hashed domain challenge, state and verification timestamps | Organization registration and domain-control workflow | Domain control is not proof of legal-entity status or representative authority. |
| Organization users and roles | Email, display name, organization membership, role, status and timestamps | Role-scoped workspace access | Personal/contact data. Need access review, correction/deletion handling and an approved retention period. |
| Authentication challenges, sessions and invitations | Email, purpose, OTP hash, expiry/attempt count, session hash, roles, invitation state and timestamps | Registration, login and invitation workflow | Treat as authentication/security data. The application has expiry/cleanup behavior, but the complete retention schedule remains unapproved. |
| Organization audit and claim disputes | Actor/user IDs, action, target, event payload, claim snapshot, description, proposed correction, evidence URLs and status history | Review, dispute handling and accountability | May contain untrusted claims or personal data. Preserve only as long as necessary; append-only history needs a documented exception/deletion design. |
| Rate-limit state | Bucket key, time window, request count | Abuse prevention and throttling | Avoid putting raw personal identifiers in keys. Verify the key derivation in code and clean expired buckets. |
| Email delivery | Recipient, sender, subject/body and provider message identifiers when email features are invoked | Confirmation, authentication or requested test delivery | The email provider may process recipient and message content. Verify actual provider, region, configuration and contract before live use. |
| Runtime and CI logs | Health results, workflow logs, deployment metadata and test summaries | Security, reliability and change control | Never log secrets, OTPs, decrypted backup payloads or confidential user data. Check each workflow's log and artifact contents. |
| Encrypted backup artifacts | Encrypted D1 and Cloudflare configuration backups, checksums, manifests and source recovery archives | Disaster recovery | GitHub artifacts currently have 90-day retention. Store a copy outside GitHub and keep the passphrase separately; avoid plaintext exports. |
| Account/provider credentials | GitHub Actions secrets, Cloudflare tokens/Worker secrets, email-provider credentials | Service authentication and operations | Secret values must remain in provider secret managers and never enter repository files, tickets or chat. |

## Retention behavior visible in code

- The Worker configuration defines a daily cleanup cron at 03:17 UTC for expired organization authentication challenges, sessions, invitation records and rate-limit buckets.
- Company-review requests have request and confirmation expiry timestamps and OTP attempt/expiry fields.
- Several identity, procedure, verification, audit and dispute histories are intended to preserve versioned or append-only history.
- GitHub Actions recovery artifacts use 90-day retention; the repository alone is not a long-term backup location.

These are code/configuration observations, not a statement that every deletion behavior has been tested end to end. A live retention test and a decision about historical/audit data deletion remain open.

## Decisions required before non-public pilot data

| Decision | Current status | Evidence needed to close |
|---|---|---|
| Legal controller / responsible entity and privacy contact | Open | Verified legal identity, jurisdiction, accountable contact |
| Purpose and lawful basis for each data category | Open | Counsel-reviewed register and user-facing notice |
| Processor/subprocessor and data-location inventory | Open | Actual provider settings, contracts/terms and regions verified |
| Retention period per category | Open | Owner and counsel approval, justified periods, expiry implementation |
| Access and disclosure | Partial | Role review, access/log audit and documented request process |
| Data subject / participant correction and deletion workflow | Open | End-to-end tested implementation and support process |
| Deletion from backups and artifact expiry | Open | Off-platform retention schedule and evidence of expiry/deletion |
| Incident notification assessment | Open | Legal decision tree, responsible person and contact/escalation plan |

Do not fill the open fields with guessed legal requirements or arbitrary default durations. The right retention period depends on data purpose, jurisdiction, contractual obligations and the actual operational design.

## Pilot boundary

The initial design-partner test should use synthetic or public-source information wherever possible. Any move to private participant data requires written scope/consent, approved data categories, retention and deletion rules, defined access roles, a recovery plan, an incident owner and an appropriate independent security review.
