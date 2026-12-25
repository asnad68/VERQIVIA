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
