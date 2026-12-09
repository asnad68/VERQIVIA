# VERQIVIA Crypto Proof Stage

## Stage

**Cryptographic Proof Layer v0.1**

## Goal

Convert a mutable JSON presentation into a resource whose integrity and signer can be independently checked.

## Delivered

- Ed25519 proof generation and verification
- SHA-256 resource binding
- deterministic object-key ordering
- strict number handling for the signing profile
- issuer/key registry
- proof envelope schema
- issuer registry schema
- public demo key discovery document
- tamper and key-lifecycle tests
- payment work frozen as a separate phase boundary

## Current controlled integration

Proof verification is now surfaced in the public Verify Web demo. The browser recalculates the SHA-256 resource binding, resolves the published demo issuer/key registry, and attempts Ed25519 signature verification through Web Crypto. When the browser cannot perform Ed25519 verification, the UI reports the limitation instead of claiming success.

The durable storage model and API read path now publish proof envelopes for identity resources. Proofs are immutable, linked by resource type/id/hash, exposed at `GET /v1/proofs/{envelope_id}`, and included in identity reads. The API verifies the current resource hash and issuer/key/signature state before reporting the proof result.

## Post-quantum migration — P0 architecture priority

The current Ed25519 proof envelope remains a classical v0.1 profile. Before production issuance, the project must inventory cryptographic dependencies and design a versioned, crypto-agile proof format with strict algorithm-to-key binding. Evaluate NIST ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) as signature candidates; do not confuse ML-KEM (FIPS 203), which is for key encapsulation, with digital signatures.

Requirements include immutable historical v0.1 verification, explicit suite identifiers, downgrade rejection, cross-runtime test vectors, issuer-key lifecycle/rotation/revocation, browser/API compatibility tests, and independent cryptographic review. Passing this stage would support only a narrowly worded claim about the verified proof profile, not a claim that the entire platform or external dependencies are quantum-resistant.

Detailed decision record: POST-QUANTUM-CRYPTOGRAPHY-STRATEGY.md.

## Experimental ML-DSA-65 profile

The standalone prototype in `src/nothing_pqc.py` creates and verifies a versioned ML-DSA-65 envelope using the repository's existing restricted canonical-JSON and SHA-256 resource-binding functions. Separate experimental schemas and unit tests cover valid verification, tampering, issuer/key lifecycle, expiry, context, profile version, schema validity and downgrade rejection.

It is not wired into the production API, production issuer registry, database storage, or public Verify Web. It is not a certification or independent audit, and official project-level ACVP known-answer vectors have not yet been added. Do not expose it for real organization issuance until the remaining gates in `docs/PQC-EXPERIMENTAL-PROFILE.md` pass.



- cross-runtime canonicalization test vectors;
- external interoperability testing;
- secure signing-key management;
- trusted issuer governance;
- revocation and audit controls;
- legal and privacy review.
