# VERQIVIA — Design-Partner Pilot Proposal

**Version:** 1.0  
**As of:** 26 December 2026  
**Stage:** Proposal for discussion; no real-organization pilot has been completed

## Purpose

Validate whether a portable, evidence-centric business identity profile improves one buyer's supplier or brand-relationship verification workflow. The pilot should test a measurable operational problem, not ask the participant to endorse VERQIVIA generally.

**Pilot principle:** begin with synthetic or public information. Do not submit confidential company data, personal data or sensitive supplier information to the current workspace until the production privacy, retention, access and security gates have been closed and the participant has approved a written data-handling scope.

## Candidate participant

One organization in one of these categories:

- A B2B marketplace or supplier platform.
- A procurement or vendor-management team.
- A B2B software product that must resolve business identity claims.
- A cybersecurity / trust-and-safety team investigating brand impersonation or false business relationships.

A named company is not considered a partner until an authorized representative agrees in writing. The public SpaceX research example is not evidence of SpaceX participation.

## Narrow use case

Choose **one** workflow at kickoff. Recommended first workflow:

> A reviewer receives a supplier or partner identity claim and needs to see which organization is being referenced, which domain or relationship is claimed, what evidence supports it, when it was checked, and whether a previous result has expired or been superseded.

Do not start by promising universal business verification, fraud prevention, regulatory compliance, or a full replacement for the participant's existing KYB controls.

## Proposed six-week structure

### Week 1 — Discovery and baseline

- Interview the workflow owner and reviewers.
- Document the current steps, decision points, evidence sources, elapsed time and failure modes.
- Agree the exact claim types and define the evaluation dataset.
- Agree success thresholds before testing, so criteria are not selected after results are known.

### Week 2 — Safety and scope

- Review data categories, purpose, access roles, retention and deletion.
- Define which information may be public, private, synthetic or prohibited.
- Agree a threat model and a rollback/stop procedure.
- Keep production confidential data out of scope until the applicable gates are independently reviewed and approved.

### Weeks 3–4 — Controlled technical evaluation

- Map the participant's agreed claims to a VERQIVIA profile.
- Compare evidence provenance and claim status against the baseline workflow.
- Test invalid, expired, missing, disputed and superseded evidence.
- Test that an unauthorized actor cannot update the record or another organization's profile.
- Record failures as well as successful runs.

### Week 5 — Blind reviewer evaluation

Give reviewers a pre-agreed set of test cases without revealing the expected result. Record reviewer decision, rationale, time spent and disagreements. Include ambiguous cases rather than only straightforward examples.

### Week 6 — Results and decision

- Compare results with the baseline and pre-agreed thresholds.
- Document false positives, false negatives, inconclusive outcomes and operational cost.
- Agree whether to stop, revise, extend or scope a paid deployment.
- Obtain written permission before publishing the participant's name, logo, results or a case study.

## Metrics to measure

Do not claim improvement before it is measured. Depending on the use case, collect:

| Metric | Measurement |
|---|---|
| Review time | Median end-to-end time against the baseline |
| Evidence completeness | Share of in-scope claims with required source, method, timestamp and scope |
| Reviewer agreement | Agreement rate against an adjudicated test set |
| False positives / negatives | Count and rate using pre-agreed definitions |
| Stale evidence handling | Whether expired or superseded claims are clearly surfaced |
| Authorization controls | Results of negative tests for cross-organization reads/writes and role escalation |
| Reliability | Availability and response-time distribution during the controlled test |
| Operational economics | Manual steps and approximate cost per reviewed identity |

Success thresholds must be agreed with the partner before evaluation. No target above is a claim of existing performance.

## Exit criteria

A pilot should be considered useful only when all of the following are true:

1. The participant agrees the baseline and evaluation dataset are representative enough.
2. Evaluation results include negative and ambiguous cases.
3. No unresolved critical/high security issue is knowingly accepted for the pilot scope.
4. Data handling, privacy, access, retention and deletion have written approval.
5. The participant can identify a measurable benefit or a clear reason to stop.
6. Any public statement or case study has explicit written approval.

## What VERQIVIA needs from a participant

- One accountable workflow owner and two or more reviewers.
- A 60-minute discovery interview and follow-up review sessions.
- A small agreed test set (synthetic/public data first).
- Agreement on baseline measures and pilot success criteria.
- Written permission for any external use of findings.

## What the participant should receive

- A workflow map and baseline summary.
- A reproducible test plan and results report.
- A register of observed issues, limitations and recommendations.
- An explicit decision record: stop, iterate or proceed to a separately scoped deployment.
- No implied endorsement, no public logo use and no obligation to purchase.

## Required safeguards

- No production credentials, API secrets, private keys or OTP codes in project issues or chat.
- No confidential or sensitive organization data before legal/privacy and security approvals.
- Do not interpret DNS or mailbox control as proof of legal-entity status or representative authority.
- Do not expose private evidence in a public profile or append-only log.
- Do not enable payments, wallet authorization or broad public onboarding during this pilot.
- Stop and notify the agreed technical owner if a material security or data-handling concern is found.

## Proposed next step

A 30-minute scoping call with a potential design partner to determine whether there is a specific costly workflow worth testing. No integration, data transfer or endorsement is implied by that discussion.

For the product's current status, limitations and technical evidence, see [Investor Overview](./INVESTOR-OVERVIEW.md) and [Production Completion Roadmap](./PRODUCTION-COMPLETION-ROADMAP.md).
