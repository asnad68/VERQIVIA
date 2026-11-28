# VERQIVIA Verification Model

## Principle

A verification label is meaningful only when the record explains what was checked and when.

VERQIVIA therefore separates:

1. the claim
2. the source/evidence
3. the verification procedure
4. the resulting status
5. the time at which the check occurred

## Minimum verification record

A future verifier should be able to answer:

- What exactly was claimed?
- Who or what is the subject?
- What source was checked?
- When was it checked?
- What procedure was used?
- What was the result?
- Has the claim since been revoked or superseded?

## Status semantics

### SELF-CLAIMED

The subject supplied the claim, but VERQIVIA has not independently established it.

### SOURCE-VERIFIED

The claim was checked against an identified source.

### VERIFIED

The claim passed a defined VERQIVIA verification procedure with sufficient evidence for the procedure's stated scope.

### REVOKED

The claim must no longer be treated as valid.

## DNS domain-control procedure

The official organization-enrollment path uses the versioned `NOTHING-DOMAIN-CONTROL-CHECK@0.1` procedure. It validates the signed, expiring VERQIVIA challenge before resolving the exact DNS TXT record. A successful initial check is persisted with a `domain_control` Evidence record and a Verification Event in the same ingestion bundle.

The result is deliberately narrow: it indicates control of that DNS record at the check time. It is not legal ownership certification, and the defined validity window does not cause DNS to be queried automatically later.

## Temporal validity windows

Claims may include `valid_from` and `valid_until` timestamps. The verifier evaluates this window at the current UTC time without rewriting the stored claim status:

- `CURRENT`: the explicit window is active;
- `EXPIRED`: the time is at or after `valid_until`;
- `NOT_YET_VALID`: the time is before `valid_from`;
- `NOT_TIME_BOUNDED`: no finite expiry is recorded, so date metadata alone cannot establish current freshness.

The interval is `[valid_from, valid_until)`: the start is inclusive and the end is exclusive. A claim with no `valid_until` is **not** treated as freshly rechecked forever. The result reports a separate validity state so historical verification status remains intact.

This is a clock/window evaluation only. It does not perform a live DNS lookup, prove ongoing domain control, or refresh evidence automatically. A production domain-control workflow must run its configured check and publish new evidence and a verification event.

## Important limitation

A verification status is always scoped.

For example, verifying that a website is controlled by an organization does not automatically verify that the organization is financially sound, licensed, reputable, or authorized to perform every activity it claims.

VERQIVIA should never convert one verified fact into an unrelated general trust judgment.

## Future audit trail

A production implementation should preserve an append-only or otherwise tamper-evident history of material verification events.

The project should investigate cryptographic signatures and timestamping before treating the audit trail as authoritative.
