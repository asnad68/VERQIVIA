# VERQIVIA Post-Quantum Cryptography Strategy

**Decision record:** 4 December 2026  
**Status:** Priority architecture plan; implementation and independent review are still required.  
**Priority:** P0 for cryptographic architecture and migration planning. No production claim of post-quantum resistance is authorized by this document.

## Executive decision

VERQIVIA will treat post-quantum cryptography (PQC) as a first-class security priority. The immediate action is not to claim that VERQIVIA is "quantum-proof" or to rush an unreviewed algorithm into production. The immediate action is to inventory cryptographic dependencies, design crypto-agile versioned proof envelopes, and test a standards-based migration path.

There is a product-level boundary: upgrading VERQIVIA's own signatures does **not** make every external platform, identity provider, wallet, TLS connection, or customer system quantum-resistant. The project can secure its own proof layer and may later help buyers inspect evidence of suppliers' PQC readiness, but cannot confer universal security on third-party systems.

## Why this became a priority

On 2 December 2026, Amazon, Anthropic, Apple, Cloudflare, Google, Meta, Microsoft, OpenAI and Oracle jointly supported accelerating migration to NIST PQC standards. On 3 December 2026, NIST said it remained confident in its PQC standards while urging faster migration and reassessment of the timelines for quantum-vulnerable cryptography. NSA also recommended accelerating PQC migration and taking inventory of cryptographic dependencies.

These statements are a reason to accelerate planned migration, not proof that currently deployed quantum computers can break all cryptography today. The joint US government statement described recent advances in frontier AI as not posing an immediate and widespread threat to current cryptography, while still urging modernization. Bitcoin's sharp fall on 3 December was a market reaction to warnings and other market pressures; a price move is not evidence that a successful quantum attack occurred.

## Current implementation: known facts

The current VERQIVIA proof implementation is **not post-quantum-resistant**:

- Proof envelope v0.1 uses Ed25519 signatures.
- The accepted proof type is currently `NOTHING-ED25519`.
- The verifier only accepts an active Ed25519 issuer key and expects a 64-byte Ed25519 signature.
- SHA-256 is used to bind a proof to the exact canonicalized resource.
- The proof envelope and issuer-key registry are versioned, but the currently supported proof algorithm is fixed rather than crypto-agile.
- The public Verify Web uses browser verification support for Ed25519; browser/client compatibility will need explicit testing for any PQC proof format.
- Production OIDC access-token verification is configured by the deployment contract to use RS256. The actual live OIDC provider and API are not configured in the recorded deployment state.
- The project has Google Workspace and SIWE/wallet authorization flows in source, but these paths and their external dependencies must be included in the full inventory. A proof-layer algorithm change alone does not modernize them or third-party TLS.

Ed25519 and RSA are based on mathematical problems that a sufficiently capable fault-tolerant quantum computer could undermine. SHA-256 resource hashing serves a different purpose and should not be casually described as "broken by Shor's algorithm". Hashes, signatures, key establishment, token signing, wallet authentication, TLS and firmware/key trust are separate components and require separate decisions.

## First implementation milestone — isolated prototype

The repository now has a standalone experimental ML-DSA-65 envelope implementation in `src/nothing_pqc.py`, using the existing `cryptography==50.0.2` dependency. The profile has separate envelope/issuer-registry schemas and regression tests. It deliberately does not alter the production Ed25519 envelope, production issuer registry, API storage/read path or browser Verify Web.

This is progress on algorithm evaluation, not a completed migration. Project-level official ACVP known-answer vectors, independent cryptographic review, end-to-end browser/API interoperability, and full dependency inventory remain open. The prototype's context/canonicalization profile is specific to this experimental version; it must not be assumed interoperable with other ML-DSA protocols unless independently tested.

See `PQC-EXPERIMENTAL-PROFILE.md` for exact behavior, test command and acceptance gates.



NIST's currently published core PQC standards include:

- **ML-DSA (FIPS 204):** a post-quantum digital-signature standard and a primary candidate to evaluate for VERQIVIA proof signatures.
- **SLH-DSA (FIPS 205):** a stateless hash-based digital-signature standard and a candidate alternative/backup signature family.
- **ML-KEM (FIPS 203):** a key-encapsulation mechanism for establishing shared secrets. It is not a digital-signature algorithm and must not be used as a replacement for Ed25519 signatures.

These standards are designed to resist known classical and quantum attack approaches. No algorithm should be described as unbreakable; standards, implementations, dependencies, operational key management and future cryptanalysis all matter.

## Required work, in order

### P0 — build an explicit cryptographic dependency inventory

Map every algorithm and its purpose, owner and migration path across:

1. Resource digests and canonicalization.
2. VERQIVIA proof signatures and issuer public-key registry.
3. API access-token/JWT validation and OIDC identity flows.
4. DNS challenge tokens and registration/authorization challenges.
5. SIWE/wallet flows and any blockchain-specific signatures.
6. HTTPS/TLS, reverse proxy, key storage, backups, logs and deployment-provider boundaries.
7. Browser-side proof verification and external client libraries.

For each component, record the algorithm, where it is implemented, affected data/keys, whether it can be rotated in software, dependencies/owner, interoperability constraints, and a tested migration option. The inventory is incomplete until each source path and deployment boundary has been checked.

### P0 — design crypto agility without breaking history

- Preserve v0.1 Ed25519 envelopes as explicitly **legacy/classical** evidence so existing records remain readable and their historical signatures can still be checked.
- Define a new, explicit versioned proof profile for post-quantum signatures. The algorithm/suite must be declared in the signed envelope and must map to an issuer registry key of the same suite.
- Remove hard-coded assumptions that every signature is 64 bytes or every key is an Ed25519 key from the future version; use strict suite-specific validation.
- Reject unknown algorithms, unsupported versions, malformed key material and algorithm-confusion/downgrade attempts. Never silently fall back to Ed25519 and label the result post-quantum.
- Maintain deterministic signing input and publish cross-runtime test vectors before releasing a new envelope version.
- Define issuer key lifecycle, rotation, retirement, revocation, historical verification and compromise handling for PQC keys before issuing real records.
- Where a transition needs interoperability, assess a dual-proof approach. A classical signature alone must never be shown as post-quantum-resistant; the status must explain exactly which proof component passed.
- Do not silently rewrite old proof envelopes. New evidence and new signatures must be append-only and reference the exact resource hash.

### P1 — build and test candidate implementations

Evaluate at least one maintained implementation of ML-DSA and an SLH-DSA alternative against the standard, licensing, maintenance, vulnerability history and supported runtimes. Do not invent a cryptographic algorithm or implement primitives from scratch.

Test:
- standards-conformant known-answer vectors;
- valid signatures, modified resource, modified signature, wrong key and wrong algorithm;
- wrong issuer/key mapping, retired/revoked key, expired key and key rotation;
- cross-runtime agreement between Python API and public/browser verification;
- signature/key sizes, payload growth, latency, memory, storage/index limits and API response limits;
- downgrade, algorithm-confusion and old-version compatibility;
- key loss/compromise/recovery and issuer-registry updates;
- complete unit, API, PostgreSQL, container and static-site test suites.

If the chosen browser environment cannot safely verify the selected standard, redesign that boundary or use a vetted verifier; do not make a UI claim it cannot verify. Any new dependency must be reviewed before adoption.

### P1 — make deployment and external dependencies explicit

A locally post-quantum proof does not make the entire service post-quantum end to end. Production readiness must separately examine TLS negotiation and certificate signatures, OIDC/JWT algorithms, storage and backups, external key management, DNS infrastructure, client software and any wallet/blockchain integration. Upstream systems may need independent upgrades.

The production service is not currently documented as live. Do not enable a real organization-issuance path merely because a PQC library or proof type has been added.

### P2 — explore a narrowly scoped customer-facing extension

After the proof layer is crypto-agile and independently reviewed, explore a claim type for **vendor PQC readiness evidence**. It could record a supplier's stated algorithm support, migration milestones, assessed components, last-review date, evidence references, exceptions and expiry/review status.

Such a record would show what evidence was inspected and by whom. It would not certify that the supplier is secure or make their systems quantum-resistant by itself. Validate this product extension with real procurement/security buyers before adding it.

## Acceptance gates before any PQC claim

VERQIVIA must not use labels such as "quantum-proof", "unbreakable", "quantum-secure platform" or "future-proof" as blanket claims.

A narrow claim such as "this proof envelope was verified with the declared ML-DSA profile" requires all of the following:

1. The proof format and registry schema explicitly identify the approved algorithm/profile.
2. The implementation passes known-answer and adversarial tests from a maintained library.
3. Independent cross-runtime verification and negative tests pass.
4. Key rotation, revocation, compromise and recovery procedures are documented and tested.
5. The public UI and API accurately distinguish legacy/classical proofs, PQC proofs, failed proofs and unknown status.
6. An independent cryptographic/security reviewer signs off on the design and implementation.
7. OpenSSL/TLS, OIDC, wallet, deployment and other dependency gaps remain clearly disclosed; they must not be implied to be covered by the proof-layer result.

## Decision summary

**Approved direction:** PQC is now a P0 architecture and migration priority. First inventory, then versioned crypto agility, then evaluate standardized PQC signatures, then implement under tests and independent review. Customer-facing PQC-readiness records are a later hypothesis.

**Not approved:** an immediate blind swap of algorithms, a custom cryptographic primitive, a claim of universal quantum resistance, or activation of paid production infrastructure without explicit approval.

## Sources

- NIST, *Post-Quantum Cryptography* — standards and migration guidance: https://csrc.nist.gov/Projects/Post-Quantum-Cryptography
- NIST, *Statement on Implications of Recent Research on Cryptographic Security* (3 Dec 2026): https://www.nist.gov/pqc/nist-statement-implications-recent-research-cryptographic-security
- NSA, *Advises Immediate Transition to Post-Quantum Cryptography* (2 Dec 2026): https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/
- Joint statement on transition to PQC by major technology firms (2 Dec 2026): https://www.anthropic.com/news/joint-statement-post-quantum-cryptography
- Reuters, reporting on the 3 Dec 2026 crypto-market selloff: https://www.reuters.com/legal/government/crypto-prices-sink-us-tech-companies-sound-quantum-security-alarm-2026-12-03/

This is a technical planning note, not an independent security audit or cryptographic certification.
