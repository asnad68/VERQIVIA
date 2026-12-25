# VERQIVIA Mobile Experience Roadmap

**Last reviewed:** 25 December 2026  
**Decision:** mobile-first progressive web app (PWA) before a separate native app, subject to founder approval for production-facing changes.

## Current repository state

The current user interface is a responsive HTML/CSS/JavaScript website hosted on GitHub Pages. The PWA foundation is now added: a manifest, standards-sized generated PNG icons, and a device-aware installation panel on the home and verification pages. Android users see an Android symbol and browser installation action; iPhone/iPad users see a phone symbol and Safari Add to Home Screen instructions. A service worker provides a network-only navigation policy and a clearly labelled offline fallback. It precaches only a dedicated offline notice and does not cache ordinary HTML pages, JSON records, or API responses. The foundation still requires successful public deployment and testing on real Android and iPhone devices. There is no separate native Android/iOS codebase yet.

## Why mobile matters

The core VERQIVIA use case is to inspect a business identity and specific verification claims. Many users should be able to open a shared URL or scan a future QR code without installing an app. A mobile experience is therefore valuable, but a mandatory native-app installation is not proven to be necessary for the first pilot.

## Phase 1 — Responsive mobile verification (existing base)

- Validate the home, search, verification-detail, evidence, status and history views on narrow screens.
- Keep primary actions easy to tap and text legible.
- Ensure links can be shared and opened on common mobile browsers.
- Keep demo data explicitly labelled as demo or public-source research; never imply that the subject company endorsed the record.
- Avoid introducing new paid services.

## Phase 2 — Installable PWA

**Implementation status:** device-aware Android/iPhone install panel added; verify successful GitHub Pages deployment and real-device presentation and installation before calling the PWA complete.

The implementation includes:
- site/manifest.webmanifest with application name, theme/background colors, start URL and display mode;
- properly sized project-owned icons;
- a service worker with a safe offline fallback for the shell only;
- service-worker registration and the manifest link on the relevant pages;
- HTTPS, path/scope validation for the GitHub Pages project-site path, and automated checks.

Security requirement: do not cache authenticated organization pages, one-time codes, session tokens, administrative endpoints, or dynamic verification responses by default. Offline messaging must say clearly when current server-side verification cannot be refreshed. A cached page must never imply that stale evidence is current.

Acceptance tests:
1. The PWA can be installed from a supported mobile browser.
2. The home/search UI opens correctly from the installed icon.
3. Online verification reads the current API response and exposes its currentness/status metadata.
4. Offline mode shows a clear unavailable/stale warning and does not fabricate a verified result.
5. The existing public website and verification-flow smoke tests continue to pass.
6. No API credentials, secrets or private organization information are embedded in the web bundle or cache.

Official background: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

## Phase 3 — Validate with pilot users

Before commissioning a native application, ask several pilot users to complete these tasks on their own phones:
- find an identity by name or VERQIVIA ID;
- understand the difference between VERIFIED, SOURCE-VERIFIED and SELF-CLAIMED;
- inspect the evidence and freshness information;
- share a verification link with a colleague;
- report whether app installation, push notifications, camera/QR scanning or organization login is actually needed.

Proceed to native development only if the pilot demonstrates a concrete advantage that a mobile website/PWA cannot deliver adequately.

## Phase 4 — Optional native Android and iOS app

If user evidence supports it, consider a cross-platform app using Expo / React Native. A shared native codebase can target Android and iOS, while reusing the existing versioned API contracts and identity/proof rules. The current HTML/CSS/JavaScript interface cannot be assumed to transfer unchanged; native screens and mobile-specific tests would still be needed.

Possible future features, only after requirements and safeguards are agreed:
- QR-code scanning that opens a canonical verification URL;
- native share sheet;
- opt-in alerts for changes to followed claims;
- authenticated organization workspace after the authentication, session, privacy and authorization gates pass.

Official technical background: https://docs.expo.dev/get-started/create-a-project/

## Costs and distribution

- A PWA can be reached through the existing website and does not itself require app-store publication.
- Google Play full distribution currently lists a one-time US$25 developer registration fee: https://support.google.com/googleplay/android-developer/answer/6112435
- Apple Developer Program currently lists US$99 per year for App Store distribution: https://developer.apple.com/help/account/membership/program-enrollment/
- Fees, developer verification and country/payment eligibility must be rechecked before spending. Do not incur fees or promise app-store availability before accounts and eligibility are confirmed.

## Out of scope for the first mobile release

- A native wallet or financial-payment feature;
- locally stored secrets or long-lived session tokens;
- offline assertions presented as freshly verified;
- a generic trust score;
- an official verification badge implying certification or endorsement;
- rebuilding the complete organization administration console before its production/security gates are passed.

## Next decision gate

Confirm that GitHub Actions tests and the published-site smoke test succeed, then test installation and the offline warning on a real Android device and an iPhone. Do not start a parallel native Android/iOS codebase until pilot feedback shows a concrete need.
