# VERQIVIA Competitive Review
**Reviewed:** 27 December 2026 · **Scope:** major company-data, KYB, continuous-monitoring and organizational-credential products.

## Executive conclusion
VERQIVIA is entering a crowded market. OpenCorporates and GLEIF provide entity reference data; Dun & Bradstreet offers global entity matching; Middesk, Trulioo and Sumsub provide business verification/KYB and ownership workflows; Alloy emphasizes ongoing KYB monitoring; GLEIF vLEI provides a governed path for legal-entity and role credentials; and the European Business Wallet initiative is developing EU business identity and data exchange infrastructure.

VERQIVIA should **not** rebuild global company registries, AML/sanctions datasets, UBO research services or a credential wallet. Its product hypothesis is narrower: a vendor-neutral, portable record of a *specific business claim* and its evidence, source, scope, verification method, freshness and lifecycle.

Public product pages show published product focus, not everything a vendor can do under a private contract. The boundaries below are product-positioning and integration opportunities, not allegations that a competitor is defective or incapable.

## 1. OpenCorporates — registry data and provenance
**Published capabilities:** API/bulk company data, primary public-source data, provenance, source information, versioned API and matching tools. See [API](https://api.opencorporates.com/), [API reference](https://api.opencorporates.com/documentation/API-Reference), [data and plans](https://opencorporates.com/info/our-data/).
**Boundary to test:** primarily company-data search, matching and source reconciliation. VERQIVIA should test whether buyers need a reusable record for relationship/authority claims, procedure, reviewer decision and lifecycle. Commercial-use and redistribution licences matter.
**VERQIVIA response:** integrate where licence and coverage permit; retain exact record, source, observation time, matched fields and match method. Never convert a fuzzy name match into legal-entity certainty. Do not rebuild its database.

## 2. Dun & Bradstreet — entity resolution and business data
**Published capabilities:** D-U-N-S identifiers, global business-reference data, entity matching and API access. D&B documentation describes confidence/match grades and per-record pricing. See [D&B Business Verification](https://docs.dnb.com/office-apps/en-US/premium/business-verification).
**Boundary to test:** focus on business matching, master data and enrichment; this differs from a neutral, claim-by-claim evidence exchange, but does not prove D&B lacks related functions. Pricing, data-use and redistribution terms must be checked.
**VERQIVIA response:** treat D-U-N-S as an external identifier, not as a trust score. Build an adapter only after a buyer need, licence and cost model are proven.

## 3. Middesk — KYB and onboarding investigation
**Published capabilities:** business verification, US TIN/EIN checks, beneficial-owner and principal checks, sanctions/PEP/adverse-media screening, international registry verification and evidence-linked AI investigation. See [Middesk verification](https://www.middesk.com/solutions/verification).
**Boundary to test:** oriented to business onboarding, KYB decisions and compliance investigations. Coverage is product- and jurisdiction-dependent.
**VERQIVIA response:** do not replicate its tax, UBO or sanctions datasets. Where a pilot needs such results, reference provider outcomes with permission, provider ID, jurisdiction, scope, timestamp, expiry and redisclosure constraints. Keep personal/UBO data private by default.

## 4. Trulioo — global business and ownership verification
**Published capabilities:** business search/verification against account-configured sources, UBO discovery, audit-ready reporting and monitoring. Its materials state 195+ country support. See [KYB verification](https://www.trulioo.com/products/kyb-business-verification) and [Business Verification API](https://developer.trulioo.com/reference/guide-business-verification).
**Boundary to test:** exact sources and results depend on account configuration and jurisdiction; global coverage does not mean identical depth or legal permissions everywhere.
**VERQIVIA response:** treat Trulioo as a potential evidence provider. Store source/provider, country, check type, observation time, result class, allowed use and expiry. Show source unavailable/inconclusive rather than fabricating a mismatch.

## 5. Sumsub — configurable KYB, company documents and UBOs
**Published capabilities:** legal-entity checks, document collection, ownership/control and associated-party checks, registry lookups, ongoing screening and manual review when registry data is insufficient. Support docs say customer policies set required data, regions and conditions. See [services](https://sumsub.com/business-verification-services/), [documentation](https://docs.sumsub.com/docs/business-verification), [coverage](https://sumsub.com/business-registry-coverage/).
**Boundary to test:** KYB outcomes are scoped to a customer's policy and regional source availability. A KYB pass does not automatically prove a separate claim such as domain control or reseller authority.
**VERQIVIA response:** represent each result as a narrowly scoped provider claim; retain its source, limits and allowed disclosure. Keep legal-entity, domain, brand and representative-authority checks distinct.

## 6. Alloy — continuous KYB monitoring
**Published capabilities:** perpetual KYB across entities, ownership and associated individuals; ongoing monitoring, event workflows, case management and AI-assisted analyst tasks. See [Alloy KYB](https://www.alloy.com/kyb-solution).
**Boundary to test:** Alloy directly addresses one-time onboarding becoming stale. VERQIVIA must not pretend that an expiry timestamp alone provides continuous monitoring. Its public focus is compliance operations and risk workflows; a portable neutral evidence layer is a separate hypothesis, not a proven missing feature.
**VERQIVIA response:** build source-specific refresh schedules and new immutable verification events only when a reliable refresh source exists; never silently overwrite old evidence.

## 7. GLEIF LEI and vLEI — governed legal-entity identity and roles
**Published capabilities:** LEI is a standardized 20-character legal-entity identifier with linked reference/relationship data. vLEI supports cryptographically verifiable entity identity and organizational-role credentials. Qualified issuers are governed through GLEIF's qualification framework. See [LEI](https://www.gleif.org/en/organizational-identity/lei-vlei/the-legal-entity-identifier-lei), [vLEI](https://www.gleif.org/en/organizational-identity/lei-vlei/the-verifiable-lei-vlei), [issuer qualification](https://www.gleif.org/en/organizational-identity/become-a-vlei-issuer-qvi).
**Boundary to respect:** this is a mature reference and credential ecosystem, not a weak incumbent to displace. VERQIVIA cannot claim equivalent issuer status without the formal qualification and governance.
**VERQIVIA response:** consume LEI/vLEI identifiers and credentials where available; use their trust chain for the claims they support. Focus on additional scoped claims and evidence packages; never label a VERQIVIA profile as vLEI.

## 8. European Business Wallets — emerging EU infrastructure
**Published direction:** proposed EU business wallets would let businesses identify each other, exchange verified data/documents, sign and timestamp documents, delegate roles and communicate securely. On 11 December 2026 the Commission announced a political agreement; formal adoption and implementation remain distinct steps. See [policy](https://digital-strategy.ec.europa.eu/en/policies/business-wallets) and [11 December announcement](https://digital-strategy.ec.europa.eu/en/news/commission-welcomes-political-agreement-european-business-wallets).
**Boundary to respect:** this is a major future identity and data-exchange infrastructure. VERQIVIA should not build a competing wallet or duplicate standardized EU functions.
**VERQIVIA response:** track final legal/technical specifications and build adapters. Test whether a cross-source evidence/lifecycle view adds value.

## Cross-market findings
1. Source coverage differs by jurisdiction, legal form, contract, update cadence and account configuration. Show exact source coverage and fail visibly when unavailable.
2. API access does not automatically grant the right to store, reuse or redistribute provider data.
3. A registry record, KYB decision, domain-control signal and cryptographic credential prove different things. Do not collapse them into one green badge.
4. Expiry is not continuous monitoring; freshness requires a real refresh mechanism and a timestamped result.
5. A signature proves key attribution and content integrity, not the truth of the underlying claim. Verifiers must decide which issuer to trust for which purpose.
6. Personal/UBO information and private review documents should not be exposed in a public profile by default.

## The candidate gap VERQIVIA must prove
Not that competitors fail to verify businesses. They do. The testable opportunity is whether buyers need a reusable, vendor-neutral way to carry one specific claim with source/publisher, evidence reference, time, verification method/version, verifier, scope, limitations, expiry and later superseding/revoking events.

OpenCorporates already has provenance features, and major KYB vendors already offer APIs, audit trails and monitoring. This is a hypothesis, not a guaranteed white space.

## Pilot evidence required before claiming superiority
- Median time to resolve a target claim.
- Duplicate checks and evidence requests avoided.
- Percentage of records with complete source attribution.
- Stale-claim detection and resolution time.
- Reviewer agreement and correction rate.
- Integration effort and cost per accepted claim.
- False-positive/negative rates on a human-adjudicated test set.

Do not claim better, faster, cheaper or more trusted until these measures are demonstrated against the customer's incumbent process.

## Decision
Keep VERQIVIA an **evidence and interoperability layer**, not a registry, AML/KYB bureau, risk-scoring engine, universal trust authority or wallet. Integrate with established providers and standards. Compete only on a measured, buyer-confirmed problem: reusable, source-attributed, scoped claim evidence with transparent lifecycle history.

This review reflects public materials available on 27 December 2026. It is not a full legal, licensing, security or vendor due-diligence audit.