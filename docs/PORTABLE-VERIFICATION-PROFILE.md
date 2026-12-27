# VERQIVIA Portable Verification Profile

## Status

This document defines an experimental **0.3-draft** exchange profile for VERQIVIA.

It is a profile and adapter format, not a claim of conformance with W3C, OpenID Foundation, GLEIF, BIMI or GS1 specifications.

## Why the profile exists

The same business identity should be usable by a human verifier and by software.

A portable profile carries the minimum structured information needed to:

- identify the subject;
- expose selected identifiers and domains;
- enumerate claims;
- link each claim to current verification state;
- express relationships;
- provide canonical verification/discovery links;
- preserve a clear boundary between verification and legal ownership.

## Core shape

```json
{
  "profile_type": "VERQIVIA-PORTABLE-VERIFICATION-PROFILE",
  "profile_version": "0.3-draft",
  "verqivia_id": "NTH-000001",
  "subject": {
    "name": "Example Corporation",
    "type": "business",
    "website": "https://example.com"
  },
  "status": "ACTIVE",
  "identifiers": [],
  "domains": [],
  "claims": [],
  "relationships": [],
  "links": {
    "verify": "https://.../verify.html?id=NTH-000001"
  }
}
```

## Claim semantics

A claim is not considered globally true merely because it appears in a profile.

Each claim should expose:

- the statement;
- the current VERQIVIA status;
- the current verification event when available;
- evidence references;
- verification scope and timing;
- an evidence-provenance assessment showing whether source title, publisher and access time are recorded;
- an evidence-freshness assessment against optional maximum-age limits defined by the exact verification procedure version.

The provenance assessment checks metadata presence only. It does not authenticate a publisher, prove that a source is authoritative, or establish that a claim is true. An unresolved evidence reference is surfaced instead of being silently counted as complete.

The freshness assessment uses only `evidence_freshness` limits in the exact registered procedure version. A procedure may set `max_age_seconds` for specific evidence types. When no limit exists, the state is `UNASSESSED`; missing access timestamps and future timestamps are surfaced separately. A stale source requires a new check and verification event, but does not automatically make the underlying claim false or revoked.

This preserves the core VERQIVIA rule:

> **Verify the claim, not the reputation of the whole company.**

## Temporal validity

Claims, domains, and relationships may include `valid_from`, `valid_until`, and a derived `validity` object. Its state is one of `CURRENT`, `EXPIRED`, `NOT_YET_VALID`, or `NOT_TIME_BOUNDED`.

The window uses UTC-normalized comparisons with an inclusive start and exclusive end. `NOT_TIME_BOUNDED` means no finite expiry was recorded; it must not be interpreted as proof that domain control is still current.

This field does not make the profile a live DNS/domain-control monitor. Real-world domain refresh requires a configured verification procedure, new evidence, and a new verification event.

## Source freshness policy

A procedure may optionally define a maximum source age by evidence type:

```json
{
  "evidence_freshness": {
    "web_page": { "max_age_seconds": 86400 },
    "public_record": { "max_age_seconds": 2592000 }
  }
}
```

These values are illustrative only. VERQIVIA does not assign default age limits: each active procedure owner must justify the limits for its source class and use case. An absent policy produces `UNASSESSED`, never `FRESH`. Expiration of a claim's validity window and age of a source observation remain separate signals.

## Relationships

The profile can express relationships such as:

- official domain;
- brand association;
- authorized agent;
- authorized partner;
- marketplace merchant account;
- digital channel.

Relationship records must carry an explicit status and scope. A relationship does not imply ownership unless the underlying claim and evidence actually establish that specific proposition.

## Interoperability boundaries

### W3C Verifiable Credentials

W3C Verifiable Credentials Data Model 2.0 is a W3C Recommendation. VERQIVIA can expose a future adapter that maps selected VERQIVIA claims into VC-compatible credentials or presentations.

That adapter must keep issuer, holder and verifier semantics explicit and must not label the current VERQIVIA profile itself as a W3C credential.

### OpenID for Verifiable Credential Issuance

OpenID for Verifiable Credential Issuance 1.0 is a Final Specification. A future VERQIVIA integration may use OpenID4VCI transport and issuance flows for credentials derived from verified VERQIVIA claims.

VERQIVIA should not invent a proprietary credential-issuance flow when an established interoperability path is available.

### GLEIF / LEI

GLEIF provides a public API for searching LEI and related organizational data. The profile therefore permits an LEI identifier to be attached to an organization without treating the LEI as a universal trust score.

A future implementation can resolve the LEI against the GLEIF ecosystem and retain the external source plus timestamp as evidence.

### BIMI

BIMI is a useful domain-level signal around authenticated email and brand indicators. VERQIVIA may reference a BIMI record as evidence or a domain signal.

A BIMI record must not be treated as proof of all corporate or trademark claims.

### GS1 Digital Link

GS1 Digital Link provides a standardized URI approach for connecting identifiers to web information. VERQIVIA can use similar resolver-oriented design patterns for its own identifiers while remaining a separate system.

## Discovery

A participating domain may publish a small discovery document at:

```text
https://example.com/.well-known/verqivia.json
```

The document should point to the canonical VERQIVIA identity and verification endpoint.

The discovery document is a pointer, not proof by itself. Domain control must still be evaluated by the configured VERQIVIA procedure.

## Security requirements

Portable profiles must be:

- immutable once published as a versioned artifact;
- bound to a specific VERQIVIA identity;
- explicit about issuer/signing information when cryptographic proof is present;
- safe to consume without executing remote code;
- free of credentials, seed phrases and private keys;
- explicit about revocation and supersession;
- clear about the difference between evidence integrity and evidence truth.

## Privacy requirements

A profile should expose only the information needed for the declared verification purpose.

Avoid collecting:

- passport scans;
- seed phrases;
- private keys;
- unnecessary personal data;
- unrelated banking information.

## Compatibility strategy

The v0.2 profile is intentionally additive.

Existing v0.1 identifiers and protocol contracts remain unchanged:

- `NTH-*` identity IDs;
- `NOTHING_*` environment variables;
- existing procedure IDs;
- existing cryptographic envelope identifiers.

A future protocol version can migrate those identifiers deliberately rather than breaking existing records.
