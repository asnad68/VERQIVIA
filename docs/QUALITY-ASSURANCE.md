# VERQIVIA Website Quality Assurance

## Current baseline

Use **WCAG 2.2 Level AA** as the practical accessibility target. Automated checks cannot prove conformance. Keyboard-only operation, zoom/reflow, contrast, screen-reader announcements and form error recovery still require human review.

## Continuous browser audit

The repository includes `.github/workflows/site-quality.yml`, which runs Google Lighthouse CLI 13.9.1 against the home, verification, support and organization pages. The workflow records accessibility, best-practices, SEO and performance scores as downloadable workflow artifacts. It does not yet enforce a minimum score because a measured baseline should be observed before setting budgets that could block releases.

Lighthouse reports are audit signals, not security or accessibility certification, and not uptime measurements.

## Security baseline

Use OWASP ASVS 5.0.0 as the stable application-security verification checklist for a future independent review. This repository has not been assessed as conformant to ASVS. Existing CSP, no-store API reads, role-scoped organization sessions and automated tests are engineering controls, not evidence of full compliance.

## Current implementation

- A shared script adds keyboard skip navigation to the main content landmark on every public page.
- Core navigation exposes Support and Status consistently.
- A public status page checks Worker/D1 readiness and the synthetic demo profile from the visitor's browser.
- The sitemap includes the principal public pages.

## Not yet completed

- Human screen-reader testing on desktop and mobile.
- Manual WCAG 2.2 AA audit, including focus order/visibility, contrast, target size, reflow and accessible authentication.
- Independent ASVS review and penetration test.
- Centralized monitoring, alert delivery, uptime history, incident-response exercises and a public SLA.
- Secure server-side sponsorship enquiry intake with a data controller, retention schedule and abuse prevention.

## References

- W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Google Lighthouse: https://github.com/GoogleChrome/lighthouse
- Lighthouse CLI 13.9.1: https://www.npmjs.com/package/lighthouse
- OWASP ASVS: https://asvs.owasp.org/


## Content Security Policy and static hosting boundary — 25 December 2026

- Browser connections from public pages are restricted to the VERQIVIA Worker API. The Google Identity Services origin is permitted only on the registration page, where that optional integration exists and remains disabled until configured.
- The frame-ancestors directive is not enforced when delivered through a CSP meta element. This static GitHub Pages deployment cannot set arbitrary HTTP response headers. A production deployment must use a response-header-capable gateway or host to apply a header CSP with frame-ancestors, HSTS, X-Content-Type-Options, Permissions-Policy and other required headers.
- Static skip links and main-content landmarks are present in HTML source, so keyboard navigation does not depend on the PWA script loading.
- Workspace and company-review pages are marked noindex and excluded from the sitemap. This is a search-engine hint, not an access-control mechanism.
