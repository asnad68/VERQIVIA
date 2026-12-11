# Product Authenticity Search — Strategy and Verification Model (Draft)

**Status:** product proposal / not yet implemented  
**Purpose:** define a safe, evidence-led path for a future VERQIVIA search experience that helps buyers assess product and seller authenticity claims.

## Executive position

The useful product is not “Google, but every result is 100% genuine.” That promise would be impossible to support across every brand, product, seller, country and physical unit. A successful search result can prove only a defined claim using the evidence and method stated.

The product hypothesis is:

> Search a brand or product once. VERQIVIA gathers the strongest available evidence, tells the buyer what has actually been checked, and never upgrades uncertainty into a green guarantee.

VERQIVIA should be a **search and evidence-resolution layer**, not a universal authenticity authority. It can provide useful answers instantly when trusted data already exists, then use an explicit confirmation workflow for cases that need a brand or manufacturer response.

## Keep four different questions separate

A result must not collapse these into one green badge:

1. **Brand and organization:** Does this legal entity control or officially represent the brand/domain?
2. **Product model:** Does the brand's authoritative catalogue list this exact model, SKU, or GTIN?
3. **Physical unit:** Does the manufacturer recognise this serial number, batch, or item-level identifier, and does it report the identifier's status?
4. **Seller and transaction:** Is this specific seller an authorized channel for the relevant market, and is there evidence that the unit came through that channel?

A model appearing in an official product catalogue does not prove that the physical item in a buyer's hand is genuine. A seller can be authorized for some products or markets without every unit in every transaction being authenticated. A copied QR code or serial number may also cause a counterfeit unit to reuse an identifier from a genuine product.

## Recommended search experience

Accept one or more of these search inputs:

- Brand and product/model name;
- GTIN/EAN/UPC, SKU, or manufacturer part number;
- QR/2D barcode contents;
- Serial or batch/lot number, when the manufacturer has a supported validation route;
- Optional country/market and seller name, to resolve ambiguity.

The first version should not require all fields. If a product name matches multiple models, ask the user to select the exact model instead of guessing.

## Evidence sources and order of preference

Use source connectors with a recorded provenance, not an uncontrolled web scrape alone.

1. **Brand-controlled evidence:** manufacturer product/serial verification API, authenticated brand portal, or a signed and scoped statement from an authorized brand system.
2. **Brand's official catalogue and reseller directory:** can establish that a model exists or a seller is listed; this alone does not authenticate a particular unit.
3. **Standards-based identifiers and data carriers:** GS1 identifiers and GS1 Digital Link can resolve a product identifier to online information. A GTIN/barcode identifies a product class or trade item; it is not, on its own, proof that a particular physical instance is genuine. A 2D carrier can also contain batch/serial data, subject to the data and security model behind it.
4. **Official public sources:** regulator, safety/recall, certificate or product-passport information, each limited to the claim that source can establish.
5. **Seller-submitted documents or user photos:** useful leads, but weaker evidence until their source, integrity and connection to the exact item are checked.

Relevant public standards and guidance:

- [GS1 Digital Link overview](https://support.gs1.org/support/solutions/articles/43000729075-what-is-gs1-digital-link-)
- [GS1 2D barcode implementation guideline](https://ref.gs1.org/guidelines/2d-in-retail/)
- [European Commission — Digital Product Passport](https://single-market-economy.ec.europa.eu/single-market-economy/single-market-economy/single-market-goods/digital-product-passport_en)

Digital Product Passport obligations are being introduced progressively for selected product groups and via specific legislation or product-specific acts. DPP availability must not be presented as a universal authenticity certification.

## Status model for buyer-facing results

Prefer explicit claim statuses over a universal trust score. Candidate statuses:

- `NO_MATCH_FOUND`: current sources did not identify a matching record; **not proof of counterfeiting**.
- `CATALOG_MATCH`: an authoritative catalogue recognises the model; the physical unit is not authenticated.
- `OFFICIAL_SOURCE_MATCH`: a stated product attribute was matched to an identified official source.
- `AUTHORIZED_SELLER_MATCH`: the seller is listed by the brand for the stated market and date; no unit-level claim is implied.
- `SERIAL_CHECK_PASSED`: an official brand-controlled system accepted a serial/lot check at the stated time; copied identifiers and physical tampering may remain unresolved.
- `BRAND_CONFIRMED_UNIT`: a brand-controlled system or authorized representative confirmed the specific unit/claim, with method and scope recorded.
- `CONFLICT_REQUIRES_REVIEW`: authoritative sources conflict or a documented anomaly exists.
- `NOT_ENOUGH_EVIDENCE`: the evidence is insufficient to draw a reliable conclusion.
- `REVOKED_OR_EXPIRED`: a prior verification is no longer current.

Reserve any statement like **counterfeit confirmed** for explicit, attributable evidence from the brand, a competent authority, or a suitable independent testing process. A missing search result, absent QR code, unknown seller, or delayed company response is not enough.

## Fast response without fake certainty

A live email exchange cannot reliably complete “in the shortest possible time” for every query. It may take hours or days and it would create spam and abuse risks if every ordinary search contacted a company.

Use a staged architecture:

1. **Resolve instantly** from the local cache, official catalogues, signed records and connected APIs already available.
2. **Show source freshness** and identify which claim each source supports.
3. **Query the brand API** when an authorized integration exists; cache only within the source's permitted freshness and reuse rules.
4. **Offer an explicit “Request brand confirmation” action** only if a real request is needed. Show the organization and claim to be sent before submission.
5. **Queue the request on the server**, deduplicate and rate-limit it, track delivery/response states, and use authenticated callbacks or a brand portal where possible.
6. If the company has not answered, show `PENDING_RESPONSE` or `NOT_ENOUGH_EVIDENCE`—never imply it has confirmed the result.

A search alone must never send an email. Publicly collected contact pages and domain mappings may be documented in Git, but private mailbox contents, employee contact details, credentials and mail-provider secrets do not belong in a public repository.

## Result card must answer “what exactly was verified?”

Every displayed result should include:

- Product identity and exact variant/market, if known;
- Claim and status in plain language;
- Evidence source and source type;
- Verification method (catalogue match, seller-directory match, brand API, signed statement, etc.);
- Time checked, source freshness and expiry/review date;
- Whether the result concerns the model, seller, or individual physical unit;
- Conflicts, limitations, and a link to the supporting source;
- A request/appeal path for correction or brand response where appropriate.

Never show a bare green “Authentic” label without this context. A signature proves who signed a statement and whether it changed after signing; it does not automatically make the signed statement true.

## Practical architecture

```text
Search UI / API
     |
Query normalization and ambiguity resolution
     |
Product + brand identity mapping
     |
Evidence resolver ---- Official catalogue connectors
     |                  Brand/serial API connectors
     |                  Authorized seller directories
     |                  GS1/Digital Link sources
     |                  Public regulator/recall/DPP sources
     |
Claim-level verification rules + freshness + conflict handling
     |
Auditable result + public evidence profile
     |
Optional explicit confirmation request -> server queue -> verified response
```

The resolver must keep a source registry (source owner, type, URL/API, supported claims, reliability limits, last checked, permitted caching and rate limits). Each result should be reproducible from its evidence references and verification event.

## Recommended MVP: narrow, prove, then expand

**Do not begin with all products in the world.** Start with one product category and one willing brand or authorized seller. Select a partner with an official product list or an item-level verification mechanism.

1. Build a small catalogue with exact model/SKU, official product-page link, market and source timestamp.
2. Make search distinguish the model match from physical-unit verification.
3. Connect one official or brand-approved source; do not fake a brand API with scraped snippets.
4. Add a request workflow for unresolved queries, but keep email dispatch disabled until a server, policy, rate limiting, delivery monitoring and authorized contact directory exist.
5. Pilot with real queries and record false matches, ambiguous products, stale data and unanswered requests.
6. Expand only after the method is validated for that category.

### Success metrics

- Time to first evidence-backed result (median and 95th percentile);
- Share of queries resolved by official or brand-controlled sources;
- Share of results that actually have item-level evidence;
- Stale-source, ambiguous-match and source-conflict rates;
- Brand response/delivery rates for explicit requests;
- Known false-positive “verified” results (target: zero);
- User comprehension: can a buyer explain what the status proves and what it does not?

## Current implementation boundary

The public VERQIVIA demo remains a static GitHub Pages site with no configured production product-authenticity connectors or email delivery service. This document is a strategy and implementation plan only. It does not claim that product search, serial verification, brand integrations, or automatic email confirmation are already live.

Before building a public product-authenticity UI, implement and test the claim/status model, evidence-source registry, source freshness metadata and explicit limitations. Do not mark the entire platform as “100% verified”; instead, make each individual claim as strong, specific and auditable as its evidence allows.
