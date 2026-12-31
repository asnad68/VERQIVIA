# VERQIVIA Pilot Evaluation Scorecard

Use this template with a design partner. Agree the definitions and thresholds before looking at results. Do not fill the results with estimates presented as observed data.

## Engagement metadata

- Participant / legal entity:
- Participant consent and public-reference permission:
- Workflow evaluated:
- Dates:
- VERQIVIA build / commit:
- Data types approved for this test:
- Whether confidential data is permitted:
- Baseline owner:
- Evaluation owner:

## Metrics

| Metric | Baseline method | Pilot method | Result | Acceptance threshold agreed in advance |
|---|---|---|---|---|
| Median time to review one claim | Time a reviewer takes using the existing process | Same reviewer/task definition in VERQIVIA | Not measured | Set with participant |
| Evidence completeness | Required evidence fields present in existing workflow | Required evidence fields present in VERQIVIA record | Not measured | Set with participant |
| Claim-scope clarity | Reviewer correctly identifies what evidence does and does not prove | Same questions against VERQIVIA record | Not measured | Set with participant |
| Reviewer agreement | Two reviewers' independent status decisions | Same reviewers and rubric | Not measured | Set with participant |
| Stale/expired claim handling | Existing process behavior | Exercise agreed stale/expired/superseded cases | Not measured | No silent success for expired evidence |
| Integration effort | Engineering hours for existing integration/process | Engineering hours for the pilot integration | Not measured | Set with participant |
| Error and recovery rate | Existing error categories and recovery steps | Same categories; document any failed lookup or verification | Not measured | No unresolved critical/high issue affecting the use case |
| Maintenance effort | Time to update/correct records | Time to update/correct the same record class | Not measured | Set with participant |
| User understanding | Short, identical reviewer questionnaire | Same questionnaire after using VERQIVIA | Not measured | Set with participant |

## Required qualitative findings

- What was materially easier?
- What remained manual?
- Which evidence sources were missing, untrusted or too expensive?
- Did any reviewer overinterpret a verification status?
- Which claim/status transitions were confusing?
- What data was unnecessary to collect?
- What would block adoption or procurement approval?
- Would the participant repeat the workflow, and under what conditions?

## Security, privacy and operational gates

Mark each Pass / Fail / Not tested and link evidence:

- [ ] Authorized scope and participant consent documented.
- [ ] No unapproved confidential data used.
- [ ] Role/authorization boundaries exercised.
- [ ] Expired, revoked and superseded evidence behavior checked where in scope.
- [ ] Backup and recovery assumptions explained accurately.
- [ ] Incident and support owner identified.
- [ ] Retention/deletion and provider processing locations approved.
- [ ] No unresolved critical/high issue affects this test.
- [ ] Public use of participant name/logo/results has written permission.

## Decision

Choose one and explain using evidence:

- Stop: the workflow has insufficient user value or unacceptable risk.
- Revise: one or more concrete problems need a new iteration.
- Extend: the current result is useful but needs a wider sample or integration test.
- Negotiate a paid engagement: measurable value and operational/legal prerequisites are sufficient.

Do not describe a pilot as regulatory certification, independent security audit, or proof of universal trust.
