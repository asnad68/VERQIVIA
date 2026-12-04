# VERQIVIA Strategy Room — Session 002

**Date:** 4 December 2026  
**Founder / originator of product idea and vision:** Mehdi Haddadi  
**Session roles:** product strategy, security architecture, skeptical buyer, commercial validation, IP/governance  
**Status:** Decision record and hypotheses to test; not evidence of customer demand.

## 1. Executive decision

**Do not position VERQIVIA as a new universal legal-entity identity registry or as a replacement for LEI/vLEI, company registries, or KYB providers.** The current market already contains strong infrastructure in those areas.

The next commercial hypothesis to test is narrower:

> Help a B2B marketplace or procurement/vendor-onboarding team inspect a supplier's selected identity claims in one evidence-linked record: which legal-entity reference was checked, which domain or channel is claimed, what evidence supports each relationship, when it was checked, and whether the claim is current, expired, revoked, or unknown.

This is a hypothesis, not a validated market need. Do not build a larger product or buy infrastructure until real target buyers confirm that the gap is painful and currently unresolved.

## 2. External landscape — observed facts

1. **GLEIF / LEI:** The Global LEI Index is publicly searchable, free to access, standardized, and includes current and historical legal-entity reference data. GLEIF also provides an API and data files.  
   Source: https://www.gleif.org/en/lei-data/global-lei-index  
   Source: https://www.gleif.org/en/lei-data/access-and-use-lei-data/

2. **GLEIF / vLEI:** vLEI is an established digital organizational identity and verifiable-credential system that covers legal-entity identity and organizational roles/authority. It is not sensible for VERQIVIA to claim that it invented portable organizational identity or should replace that ecosystem.  
   Source: https://www.gleif.org/en/organizational-identity/lei-vlei/the-verifiable-lei-vlei  
   Source: https://www.gleif.org/en/organizational-identity/get-an-lei-vlei/get-a-vlei

3. **OpenCorporates:** Its API offers access to a large company-data set and emphasizes data provenance and primary public sources. It already serves application and onboarding use cases. A generic company directory/API is therefore not a sufficient differentiator for VERQIVIA.  
   Source: https://api.opencorporates.com/  
   Source: https://opencorporates.com/plug-in-our-data/

4. **Domain-control checks:** Google Search Console supports domain ownership verification through DNS TXT records. Domain-control challenges are established technology, not a product moat on their own. A domain-control result proves control of the domain at the observation time; it does not, by itself, prove legal-entity existence, trademark ownership, or a person's authority to represent a company.  
   Source: https://support.google.com/webmasters/answer/9008080

**Implication:** VERQIVIA needs to complement these systems by connecting specific claims to sources, verification methods, scope, timestamps, expiry, and revocation. Whether buyers value that connection is still unknown.

## 3. Provisional product direction

### What VERQIVIA may test

A small, portable evidence-and-freshness layer for a narrowly defined supplier identity workflow. The record could link:

- an existing legal-entity identifier or official registry record;
- a claimed official domain or selected business channel;
- the evidence and method supporting each claim;
- a checked-at time and validity window, where appropriate;
- a visible distinction between current, self-claimed, expired, revoked, not-yet-valid, and unknown states.

The product must preserve the difference between:
- **domain control** — who can publish the expected proof at a domain now;
- **legal-entity identity** — which entity an authoritative registry records;
- **the relationship between them** — a separate claim requiring its own evidence/review;
- **authority to represent the entity** — another separate claim, not inferred from DNS alone.

### What VERQIVIA must not claim

- that a DNS TXT challenge certifies a company or its trademark;
- that one green badge means a business is universally trustworthy;
- that a self-claimed link between a company name and domain is independently verified;
- that VERQIVIA replaces GLEIF, vLEI, official registries, or regulated KYB processes;
- that the product is production-ready, independently audited, or commercially validated.

## 4. First customer segment to test

**Primary hypothesis:** B2B marketplaces or procurement/vendor-onboarding teams that must distinguish a supplier's legal identity from its declared official domain and selected business claims.

Why start here: the workflow has a concrete operator, an operational decision, and an identifiable alternative process. However, the existence of this problem and willingness to pay have not yet been established.

Do not attempt to interview every possible segment at once. Brand-protection teams and authorized distributors can be revisited later if the first segment does not show enough pain.

## 5. Customer discovery plan — no invented evidence

Complete five short conversations with people responsible for supplier onboarding, procurement operations, marketplace trust, or vendor risk. Record only what participants actually say.

Ask:
1. Tell me about the most recent supplier onboarding where the legal identity, official domain, or contact channel was hard to establish.
2. How do you verify the entity and its domain today? Which registries, tools, or manual checks do you use?
3. Where does the process fail, become slow, or leave uncertainty? How often does that happen?
4. Which evidence or status do you need but cannot conveniently get from current tools?
5. Would you test a small evidence-linked profile using synthetic or approved data? Who would need to approve a pilot, and what would make it useful?

Record for each conversation: role and company type (with permission), actual recent example, existing workaround, frequency, operational cost/risk, missing evidence, willingness to test, and follow-up owner. Do not record unnecessary personal data or confidential supplier information.

### Decision thresholds for this small discovery round

- **Continue:** At least three of five interviewees independently describe a substantially similar recurring problem, and at least two agree to a concrete follow-up or test.
- **Pivot:** Buyers have the problem but existing tools already solve it well, or the real unmet need is narrower/different.
- **Pause:** The problem is rare, low-cost, has no clear owner/budget, or nobody wants to test a solution.

These thresholds are a lightweight decision aid, not statistically representative market research.

## 6. Near-term sequence to 17 December

1. Keep scope frozen to one supplier identity/domain workflow and synthetic data.
2. Reproduce the public demo and keep CI green on the exact candidate commit.
3. Enforce required CI checks on the GitHub default branch before treating green builds as a merge gate; the current branch status check found no branch-protection rule.
4. Prepare the five-interview script and record actual evidence.
5. Produce a short, reproducible demo showing the evidence, scope, check time, expiry, and uncertainty of one claim.
6. Ask an independent senior engineer to review authorization boundaries, DNS challenge handling, claim relationships, key governance, and persistence.
7. Make a documented GO / PIVOT / PAUSE decision based on test results and customer evidence — not on the calendar alone.

## 7. Engineering and launch blockers

As of this session, the latest project record said there was no live API/PostgreSQL service in the connected Render workspace and Portal API/OIDC was not live. That infrastructure state was not rechecked during this strategy session. Confirm it before making a current deployment claim.

The default branch's lack of enforced branch protection also remains open. Independent security review, production monitoring, backup/restore evidence, privacy/legal review, signing-key governance, name clearance, and real customer/pilot evidence are not documented as complete.

No paid services, public registration, real organization issuance, or payment/wallet functions should be enabled to meet the 17 December target.

## 8. Session conclusion

The strongest responsible next move is **customer validation before more feature development**. Technically, the prototype is advancing; commercially, the central question remains unanswered: will a real buyer change its supplier-onboarding workflow to use VERQIVIA, and why would existing entity-data, identity, registry, and domain-checking tools not be sufficient?

Until that question has evidence behind it, the universal-verification vision remains a long-term ambition rather than a demonstrated business.
