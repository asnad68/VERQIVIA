# Experimental ML-DSA-65 Proof Profile

**Status:** Research prototype; not production-ready and not integrated into public Verify Web or API.  
**Standard:** NIST FIPS 204 ML-DSA-65.  
**Implementation:** Python \`cryptography\` package; the repository currently pins version 50.0.2 in development and production requirements.

## Purpose

This prototype proves that the project can create and verify a detached signature using a standardized post-quantum digital-signature algorithm while preserving the existing Ed25519 proof profile unchanged. It is an isolated profile to test format, registry binding, algorithm-confusion rejection, key validity and test strategy.

It does **not** make the current public demo, API, TLS, OIDC, wallet integrations or any third-party platform post-quantum-resistant.

## Files

- \`src/nothing_pqc.py\`: key-generation helper, envelope creation, structural validation, and ML-DSA-65 verification for this experimental profile.
- \`schema/pqc-proof-envelope.schema.json\`: JSON Schema for the experimental envelope.
- \`schema/pqc-issuer-registry.schema.json\`: separate registry schema for ML-DSA-65 public keys.
- \`tests/test_pqc_proof.py\`: generated-key sign/verify, tamper, issuer/key lifecycle, expiry, version, context, algorithm-downgrade and schema tests.

The current production Ed25519 envelope (\`schema/proof.schema.json\`, \`src/nothing_proof.py\`, the production issuer registry and browser Verify Web) is not modified by the prototype. The public demo proof remains on its existing profile.

## Envelope rules

The profile explicitly declares \`VERQIVIA-PQ-PROOF-EXPERIMENTAL\`, version \`0.1-experimental\`, and algorithm \`ML-DSA-65\`. The signature signs the canonicalized envelope metadata, including the resource hash, issuer/key identifiers, profile, version and fixed context. The resource hash binds the proof to the exact resource under the repository's existing restricted canonical-JSON subset.

The profile uses a fixed cryptographic context string for domain separation. Verification rejects unknown profile versions, unsupported algorithms, wrong contexts, malformed key/signature encodings, mismatched key type, unknown/revoked/retired keys, and invalid key time windows. It never silently falls back to Ed25519.

When the caller supplies `at_time`, that exact timezone-aware timestamp is used for validity checks. When omitted, the verifier uses the current UTC time; a future-dated proof therefore fails closed by default. Historic verification must pass an explicit observation time and should only be used when the caller can justify that time.

The ML-DSA-65 profile uses a 1,952-byte raw public key and 3,309-byte signature. Base64url without padding represents these as 2,603 and 4,412 characters respectively. That is significantly larger than the existing Ed25519 public key and signature (32 and 64 bytes), so response-size limits, browser performance and UX must be measured before integration.

## Run the focused tests

From the repository root, with the pinned development requirements installed:

~~~bash
python -m unittest tests.test_pqc_proof -v
~~~

The entire existing suite also needs to pass:

~~~bash
python -m unittest discover -s tests -v
python scripts/preflight.py
~~~

The automated test creates an ephemeral ML-DSA-65 keypair and verifies proofs during the test run. It does not write private keys or PQC proofs to the repository or public demo.

## What has been tested by this prototype

- Runtime signing and verification using the library's ML-DSA-65 API.
- Exact resource hash binding and mutation rejection.
- Exact key algorithm binding; no classical downgrade.
- Issuer and key status checks, key validity windows and exclusive expiry.
- Strict profile version, context, envelope identifier and field validation.
- JSON Schema validity for a generated envelope and registry.

These are project-level regression tests, not an independent cryptographic audit, a CMVP/FIPS 140 validation, or a full independent implementation check. No official NIST ACVP known-answer vector has yet been added to the VERQIVIA project tests, and no independent cryptographer has reviewed this code.

## Mandatory gates before integration or production use

1. Add and verify official, versioned FIPS 204/ACVP known-answer vectors or another independently validated interoperability test set.
2. Obtain an independent cryptographic and protocol review.
3. Preserve a safe historical verification path for Ed25519 v0.1 records while distinguishing them from the new profile.
4. Define trusted issuer enrollment, key custody, rotation, compromise/recovery, revocation, and historical proof validation.
5. Integrate the format into a new API/profile version without allowing unsupported algorithms or downgrade.
6. Implement browser or client verification using a maintained, reviewed implementation; do not make the browser claim a proof passed unless it actually verified it.
7. Measure the larger key/signature and payload impacts on API limits, database indexes/storage, rate limits, caches and user experience.
8. Separately assess TLS, OIDC/JWT, wallet/SIWE, hosted infrastructure and customer dependencies. They are not upgraded by this proof module.
9. Keep production issuance disabled until the deployment, signing-key governance, security and legal/privacy gates are also evidenced.

## Security language

The proper claim for a future integrated record would be limited to a named proof profile and exact verification outcome. Do not call VERQIVIA “quantum-proof”, “unbreakable”, or universally quantum-resistant. The project is implementing a path for a particular standardized signature profile, not a guarantee about all algorithms, implementations or surrounding systems.

## References

- NIST FIPS 204, Module-Lattice-Based Digital Signature Standard: https://csrc.nist.gov/pubs/fips/204/final
- \`cryptography\` ML-DSA API documentation: https://cryptography.io/en/stable/hazmat/primitives/asymmetric/mldsa/
- NIST Post-Quantum Cryptography: https://csrc.nist.gov/Projects/Post-Quantum-Cryptography
