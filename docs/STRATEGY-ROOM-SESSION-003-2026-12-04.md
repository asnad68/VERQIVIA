# Strategy Room — Session 003: Post-Quantum Security

**Date:** 4 December 2026  
**Founder / originator of product idea and vision:** Mehdi Haddadi  
**Topic:** Whether post-quantum cryptography should become a top development priority for VERQIVIA  
**Decision status:** Approved as a P0 security-architecture priority; no PQC implementation or certification is claimed by this record.

## 1. User concern and framing

The founder raised the risk that sufficiently capable quantum computers may undermine widely deployed public-key cryptography and asked that this become a leading development priority for VERQIVIA. The concern is technically legitimate. It must, however, be framed accurately: today's warnings support accelerating preparation and migration; they do not prove that current quantum computers can decrypt every platform's private keys or that Bitcoin's cryptography has already been broken.

## 2. Evidence reviewed

- **2 Dec 2026 — joint technology-company statement:** Amazon, Anthropic, Apple, Cloudflare, Google, Meta, Microsoft, OpenAI and Oracle supported accelerating migration to NIST post-quantum cryptography standards.  
  https://www.anthropic.com/news/joint-statement-post-quantum-cryptography
- **2 Dec 2026 — NSA guidance:** the NSA recommended accelerated PQC migration, cryptographic dependency inventories, risk prioritization and cryptographic agility.  
  https://www.nsa.gov/Press-Room/Press-Releases-Statements/Press-Release-View/Article/4662430/nsa-advises-immediate-transition-to-post-quantum-cryptography-to-protect-nation/
- **3 Dec 2026 — NIST statement:** NIST said it remained confident in its PQC standards while urging migration to be accelerated and quantum-vulnerable cryptography timelines to be re-evaluated.  
  https://www.nist.gov/pqc/nist-statement-implications-recent-research-cryptographic-security
- **3 Dec 2026 — Bitcoin selloff reporting:** Bitcoin experienced a sharp decline amid renewed cryptographic warnings and broader market pressures. A price move is not proof of a successful quantum attack.  
  https://www.reuters.com/legal/government/crypto-prices-sink-us-tech-companies-sound-quantum-security-alarm-2026-12-03/
- **NIST standards page:** ML-KEM (FIPS 203), ML-DSA (FIPS 204) and SLH-DSA (FIPS 205) are published PQC standards.  
  https://csrc.nist.gov/Projects/Post-Quantum-Cryptography

## 3. Technical finding inside VERQIVIA

The current proof implementation uses an Ed25519 signature envelope (proof type NOTHING-ED25519) and SHA-256 to bind the proof to an exact canonicalized resource. The verifier is currently limited to Ed25519 keys and signatures. Accordingly, the current proof profile is **not post-quantum-resistant**.

These mechanisms must not be conflated:
- Ed25519 is a public-key signature system based on elliptic-curve cryptography.
- SHA-256 is used as a resource digest, not as the signature algorithm.
- ML-DSA and SLH-DSA are candidate standardized post-quantum signature algorithms.
- ML-KEM is a key-encapsulation mechanism; it is not a signature replacement.

Changing only VERQIVIA's proof signature would not upgrade its TLS termination, OIDC/JWT algorithms, wallet/SIWE integrations, hosting provider or customer platforms. Those dependencies require a separate inventory and migration plan.

## 4. Decision

**Post-quantum cryptography becomes a P0 security-architecture priority.**

The project will first:
1. inventory cryptographic algorithms, data, key owners, deployment boundaries and migration constraints;
2. design a versioned, crypto-agile proof envelope with explicit algorithm/key binding;
3. preserve historical v0.1 Ed25519 verification while preventing it from being labelled post-quantum-resistant;
4. evaluate NIST-standardized ML-DSA and SLH-DSA implementations using known-answer, adversarial, compatibility and performance tests;
5. design issuer-key rotation, revocation, compromise and recovery before real PQC-signed records;
6. request independent cryptographic review before making a customer-facing PQC claim.

The detailed design and acceptance gates are in [POST-QUANTUM-CRYPTOGRAPHY-STRATEGY.md](POST-QUANTUM-CRYPTOGRAPHY-STRATEGY.md).

## 5. Product boundary and possible differentiation

VERQIVIA cannot make every famous platform quantum-resistant by itself. A more credible approach is:

- make VERQIVIA's own proof system crypto-agile and migrate it to a reviewed PQC profile;
- clearly disclose any components still using classical cryptography;
- after the proof layer is ready, consider an evidence-linked supplier claim that reports the state of a vendor's PQC migration, the components assessed, the evidence examined, exceptions and review date.

Such a record must never be sold as a universal security certification. It can describe documented evidence and the scope of checks, not guarantee that a vendor is secure.

## 6. Non-decisions / guardrails

This meeting does not:
- claim that quantum computers currently break all RSA/ECC keys;
- claim that the latest AI disclosures constitute an immediate widespread cryptographic break;
- claim that the current VERQIVIA proof implementation is PQC-resistant;
- authorize a rushed cryptography-library installation or custom algorithm;
- authorize paid infrastructure, public issuance, wallet activation or production deployment.

Do not use the terms "quantum-proof", "unbreakable", or "future-proof" as blanket product claims.

## 7. Immediate next action

Finish the dependency inventory and proof-format design before implementing new signatures. Continue to require green CI, exact standard profiles, cross-runtime vectors, negative/downgrade tests, key lifecycle tests and independent review. Customer-facing PQC readiness must be validated with real procurement/security buyers before it is added to the product scope.

## Outcome

The quantum-security concern is accepted as a top technical priority, but the delivery path is standards-based migration and verifiable scope—not a claim to solve every platform's security problem with one new project.
