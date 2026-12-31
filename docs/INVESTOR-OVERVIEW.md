# VERQIVIA — Investor & Strategic-Partner Overview

**Version:** 1.0  
**As of:** 1 January 2027  
**Classification:** Non-confidential overview  
**Stage:** Working technical pilot; commercial validation not yet demonstrated

## The proposition

**VERQIVIA is building a portable, evidence-centric way to inspect business identity claims.** Rather than presenting one unexplained “trusted company” badge, it links a specific claim to its source, verification method, scope, timestamp, status and lifecycle history—then makes the result available to people and software.

The commercial hypothesis is that procurement teams, B2B marketplaces and business software can reduce repeated manual checks and better distinguish a real business identity from an unsupported name, domain or claimed relationship.

## The initial problem to solve

Business identity information is fragmented across company registries, domains, email, supplier systems, marketplaces, trust centres and human review. A signal that proves one fact is often misread as proof of another. For example, control of a domain does not by itself prove legal-entity status, trademark ownership or authority to represent a brand.

VERQIVIA is designed to keep these boundaries visible and to make evidence inspectable instead of hiding them behind one universal trust score.

## First market wedge

The first product should focus on a narrow, testable use case:

**Supplier and brand-relationship verification during B2B onboarding**, especially where a reviewer needs to inspect an organization's canonical identity, an official domain, a claimed business relationship, the evidence behind the claim and any later status change.

The initial buyer to validate is a procurement, trust-and-safety, marketplace operations or B2B-platform team that currently repeats manual identity checks. This is a target segment—not a claim that a customer has already adopted VERQIVIA.

## What the product is intended to provide

- A stable identity reference and canonical public verification view.
- Claim-level statuses rather than a single company-wide score.
- Evidence provenance, verification procedure/version and event history.
- A machine-readable Portable Verification Profile and API.
- Cryptographic proof verification for record integrity and issuer/key attribution.
- Explicit lifecycle handling, including expiry, revocation and supersession.

A valid signature establishes that a particular key signed specific content; it does not prove that every underlying business statement is true. VERQIVIA does not replace official company registries, legal advice, trademark offices, email security, domain registration or a customer's own KYB process.

## What exists today

The public repository contains a working prototype and controlled pilot components:

- **Verify Web:** [public demo](https://asnad68.github.io/VERQIVIA/verify.html)
- **Source code and tests:** [GitHub repository](https://github.com/asnad68/VERQIVIA)
- **Public API and D1 persistence:** demo identity records and selected verification artifacts are served from the deployed Cloudflare Worker.
- **Organization workspace:** supports domain-control and same-domain mailbox checks, short-lived sessions, role-scoped access and profile revision controls for controlled testing.
- **Automated checks:** the test suite and CodeQL workflows passed on the repository's 26 December 2026 main-branch snapshot. See [Tests](https://github.com/asnad68/VERQIVIA/actions/runs/51825696333) and [CodeQL](https://github.com/asnad68/VERQIVIA/actions/runs/51825696363).

The live examples are synthetic or research-only. The SpaceX example is public-source research, not a SpaceX-issued, signed, approved or endorsed identity. No paying customer or completed real-organization pilot is evidenced by the repository as of this date.

## Why this may be differentiated

VERQIVIA is not proposing to become another company registry or a replacement for KYB providers. Its hypothesis is that it can provide a provider-neutral layer across sources and systems:

1. Each claim retains its own evidence and scope.
2. Multiple evidence providers can be represented without hiding provenance.
3. Human and machine consumers can inspect the same canonical record.
4. Historical verification events and status changes remain explicit.
5. The identity record can be reused across multiple business workflows.

This differentiation remains a hypothesis until tested against existing vendor workflows and measured with real pilot users.

## Commercial model to validate

Potential models—not yet validated or offered as production pricing—include:

- API access for platforms and enterprise workflows.
- Managed verification workflows and evidence packages.
- Private evidence access, audit exports and policy integration.
- Enterprise support, usage tiers and integration services.

Do not infer that a production service-level agreement, external source licence, legal assurance or enterprise security certification is available today.

## First 90-day evidence plan

The first objective is proof of demand and reliability, not a broad global launch.

1. Interview 10–15 target buyers and map their current verification workflow and costs.
2. Recruit one design partner and agree a narrow, synthetic-data-first evaluation.
3. Close the legal/privacy and operational prerequisites before accepting real confidential data.
4. Obtain an independent, scoped security review and remediate material findings.
5. Demonstrate measurable value against the partner's baseline: review time, evidence completeness, reviewer agreement, stale-claim handling and error rates.
6. Only then define production pricing, service levels, an investment amount and the next hiring plan.

These are proposed milestones, not completed achievements or guaranteed outcomes.

## Partnership sought

VERQIVIA is looking first for:

- A design partner willing to define and evaluate one real workflow.
- A cybersecurity or digital-trust mentor who can challenge the threat model and architecture.
- A suitable accelerator or non-dilutive sponsor to fund independent review, privacy/legal work, recovery testing and pilot validation.
- After pilot evidence and company/team eligibility are clear, appropriate pre-seed investors.

No valuation or fixed funding ask is stated in this non-confidential overview. A credible budget should follow a scoped implementation plan, external quotes and confirmation of the legal entity and programme eligibility.

## Readiness and material open gates

VERQIVIA is **not yet represented as fully enterprise-production-ready**. Open items include live backup/restore to a separate database, Cloudflare configuration recovery, privacy/controller and retention decisions, organization SSO/OIDC, independent security testing, a fully exercised monitoring incident path, custom-domain verification, end-to-end live email verification and a voluntary real-organization pilot. Primary production signing is not yet migrated to a fully reviewed post-quantum profile. Payments and wallet-based authorization remain disabled.

The detailed evidence register is in [Production Completion Roadmap](./PRODUCTION-COMPLETION-ROADMAP.md) and [Release Readiness](./RELEASE-READINESS.md).

## Suggested evaluation questions

A serious evaluator should ask:

- Which existing verification task is painful enough that a buyer will pay to improve it?
- Which evidence sources are authoritative for each claim, and what are the licensing costs?
- How are fraudulent, stale, disputed and revoked claims handled?
- What happens when VERQIVIA, its signing key, the database or an upstream source is unavailable?
- What is the measurable improvement over the customer's current process?
- Who is accountable for privacy, incident response, key custody and service continuity?

We welcome rigorous scrutiny. The project's goal is to earn trust with evidence—not to ask partners to assume it.

## Current preparation material

For a scoped design-partner conversation, use the [Commercial Pilot Kit](COMMERCIAL-PILOT-KIT.md) and [Pilot Evaluation Scorecard](PILOT-EVALUATION-SCORECARD.md). For current operational limits, use the [Security Readiness Report](SECURITY-READINESS-REPORT.md) and [Production Completion Roadmap](PRODUCTION-COMPLETION-ROADMAP.md). The current work adds repository controls and recovery-input validation but does not close independent audit, legal/privacy, full Cloudflare restore or real-customer validation gates.
