import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


class PublicSiteSmokeTests(unittest.TestCase):
    def read(self, name: str) -> str:
        return (SITE / name).read_text(encoding="utf-8")

    def test_portal_is_csp_compatible_and_wired(self) -> None:
        page = self.read("portal.html")
        self.assertIn('Content-Security-Policy"', page)
        self.assertIn('<link rel="stylesheet" href="./portal.css">', page)
        self.assertIn('<script src="./portal-draft.js" defer></script>', page)
        self.assertIn('<script src="./portal.js" defer></script>', page)
        self.assertIn('id="official-channels"', page)
        self.assertNotIn("<style>", page)
        self.assertNotIn("<style ", page)

    def test_portal_has_no_production_auth_or_payment_claim(self) -> None:
        page = self.read("portal.html")
        self.assertIn("authorized user can submit it to a private server intake", page)
        self.assertIn("does not verify ownership or create an official production identity", page)
        self.assertNotIn("Pay registration fee", page)

    def test_core_public_pages_link_to_portal(self) -> None:
        for name in ("index.html", "pilot.html", "commercial.html", "register.html"):
            page = self.read(name)
            self.assertIn('href="./portal.html"', page, name)

    def test_sitemap_excludes_private_portal(self) -> None:
        sitemap = self.read("sitemap.xml")
        self.assertNotIn("https://verqivia.ir/portal.html", sitemap)

    def test_portal_js_contains_no_external_network_call(self) -> None:
        script = self.read("portal.js")
        self.assertNotIn("fetch(", script)
        self.assertNotIn("XMLHttpRequest", script)


    def test_core_public_pages_link_to_support(self) -> None:
        for name in ("index.html", "commercial.html", "pilot.html"):
            page = self.read(name)
            self.assertIn('href="./support.html"', page, name)

    def test_support_page_explains_its_non_transactional_scope(self) -> None:
        page = self.read("support.html")
        self.assertIn("experimental prototype", page.lower())
        self.assertIn("not currently accepting donations", page.lower())
        self.assertIn("not an offer of investment", page.lower())
        self.assertIn("does not send", page.lower())
        self.assertIn("sponsorship", page.lower())
        self.assertIn('id="support-interest-form"', page)

    def test_support_request_builder_is_local_only(self) -> None:
        script = self.read("assets/support.js")
        self.assertNotIn("fetch(", script)
        self.assertNotIn("XMLHttpRequest", script)
        self.assertNotIn("localStorage", script)
        self.assertNotIn("sessionStorage", script)
        self.assertIn("URL.createObjectURL", script)
        self.assertIn("VERQIVIA_SPONSORSHIP_ENQUIRY_DRAFT_V1", script)

    def test_sitemap_includes_support(self) -> None:
        sitemap = self.read("sitemap.xml")
        self.assertIn(
            "https://verqivia.ir/support.html",
            sitemap,
        )


    def test_status_page_checks_live_readiness_and_demo_profile(self) -> None:
        page = self.read("status.html")
        script = self.read("assets/status.js")
        self.assertIn("A live check is not an uptime guarantee", page)
        self.assertIn("every six hours", page)
        self.assertIn("Scheduled health-check history", page)
        self.assertIn("Health incident history", page)
        self.assertIn("id=\"status-refresh\"", page)
        self.assertIn("connect-src 'self' https://verqivia-company-review.asnad-jajarm.workers.dev", page)
        self.assertIn('cache: "no-store"', script)
        self.assertIn('credentials: "omit"', script)
        self.assertIn('"/readyz"', script)
        self.assertIn('"/v1/identity/NTH-000001/profile"', script)
        self.assertIn("Promise.allSettled", script)

    def test_shared_script_adds_skip_navigation_and_support_status_links(self) -> None:
        script = self.read("assets/pwa-register.js")
        self.assertIn("Skip to main content", script)
        self.assertIn('mainContent.id = "main-content"', script)
        self.assertIn('addNavLink("./support.html", "Support")', script)
        self.assertIn('addNavLink("./status.html", "Status")', script)

    def test_status_is_in_sitemap(self) -> None:
        self.assertIn("https://verqivia.ir/status.html", self.read("sitemap.xml"))


    def test_all_public_pages_have_static_keyboard_skip_navigation(self) -> None:
        for path in sorted(SITE.glob("*.html")):
            page = path.read_text(encoding="utf-8")
            with self.subTest(page=path.name):
                self.assertIn('<a class="skip-link" href="#main-content">Skip to main content</a>', page)
                self.assertIn('<main id="main-content"', page)

    def test_all_pages_use_a_narrow_worker_csp(self) -> None:
        worker = "https://verqivia-company-review.asnad-jajarm.workers.dev"
        for path in sorted(SITE.glob("*.html")):
            page = path.read_text(encoding="utf-8")
            match = re.search(r'Content-Security-Policy" content="([^"]+)', page)
            with self.subTest(page=path.name):
                self.assertIsNotNone(match)
                csp = match.group(1)
                self.assertIn("connect-src 'self' " + worker, csp)
                self.assertNotIn("connect-src 'self' https:;", csp)
                self.assertNotIn("frame-ancestors", csp)
                self.assertIn("base-uri 'self'", csp)
                self.assertIn("object-src 'none'", csp)
                self.assertIn("form-action 'self'", csp)
                self.assertIn('name="referrer" content="no-referrer"', page)

    def test_google_identity_permission_is_limited_to_registration_page(self) -> None:
        register = self.read("register.html")
        self.assertIn("https://accounts.google.com", register)
        for path in sorted(SITE.glob("*.html")):
            if path.name == "register.html":
                continue
            with self.subTest(page=path.name):
                self.assertNotIn("https://accounts.google.com", path.read_text(encoding="utf-8"))

    def test_indexable_pages_have_canonical_urls_and_private_pages_are_noindex(self) -> None:
        for path in sorted(SITE.glob("*.html")):
            page = path.read_text(encoding="utf-8")
            noindex = 'name="robots" content="noindex, nofollow"' in page
            with self.subTest(page=path.name):
                if noindex:
                    self.assertNotIn('rel="canonical"', page)
                else:
                    self.assertIn('rel="canonical" href="https://verqivia.ir/', page)
        for name in ("404.html", "offline.html", "company-review.html", "portal.html"):
            self.assertIn('name="robots" content="noindex, nofollow"', self.read(name))

    def test_privacy_notice_discloses_open_production_privacy_gates(self) -> None:
        page = self.read("privacy.html").lower()
        self.assertIn("has not yet published a complete production data-controller identity", page)
        self.assertIn("retention/deletion schedule", page)
        self.assertIn("cloudflare d1", page)
        self.assertIn("resend", page)
        self.assertIn("does not send the form to verqivia", page)
        self.assertIn("wallet connection and payment features remain disabled", page)

    def test_organization_workspace_warns_against_confidential_data(self) -> None:
        page = self.read("organization.html").lower()
        self.assertIn("controlled testing only", page)
        self.assertIn("do not submit confidential data", page)
        self.assertIn("retention/deletion schedule", page)
        self.assertIn("./privacy.html", page)

    def test_private_workspace_is_not_in_the_sitemap(self) -> None:
        sitemap = self.read("sitemap.xml")
        self.assertNotIn("/portal.html", sitemap)
        self.assertNotIn("/company-review.html", sitemap)
        self.assertIn("https://verqivia.ir/verify.html</loc>", sitemap)

    def test_all_public_html_pages_have_complete_document_shell(self) -> None:
        html_files = sorted(SITE.glob("*.html"))
        self.assertTrue(html_files)
        for path in html_files:
            page = path.read_text(encoding="utf-8")
            lower = page.lower()
            with self.subTest(page=path.name):
                for tag in ("html", "head", "body"):
                    opening_count = lower.count("<" + tag + " ") + lower.count("<" + tag + ">")
                    closing_count = lower.count("</" + tag + ">")
                    self.assertEqual(
                        opening_count,
                        1,
                        f"{path.name} must contain exactly one opening {tag} tag",
                    )
                    self.assertEqual(
                        closing_count,
                        1,
                        f"{path.name} must contain exactly one closing {tag} tag",
                    )

    def test_all_public_html_pages_have_csp_and_resolve_local_assets(self):
        html_files = sorted(SITE.glob("*.html"))
        self.assertTrue(html_files)

        for path in html_files:
            page = path.read_text(encoding="utf-8")
            with self.subTest(page=path.name):
                self.assertIn("Content-Security-Policy", page)
                script_tags = re.findall(r"<script[^>]*>", page, re.IGNORECASE)
                self.assertTrue(
                    all("src=" in tag.lower() for tag in script_tags),
                    f"{path.name} contains an inline script tag",
                )
                self.assertNotIn("<style", page.lower())
                for match in re.finditer(
                    r'''(?:href|src)="([^"]+)"''',
                    page,
                    re.IGNORECASE,
                ):
                    target = match.group(1).split("#", 1)[0].split("?", 1)[0]
                    if target in {"", ".", "./"} or target.startswith(
                        ("#", "/", "http:", "https:", "mailto:")
                    ):
                        continue
                    self.assertTrue(
                        (path.parent / target).resolve().is_file(),
                        f"{path.name} references missing local asset: {target}",
                    )

    def test_homepage_exposes_guarded_official_confirmation_option(self) -> None:
        homepage = self.read("index.html")
        script = (SITE / "assets/company-confirmation.js").read_text(encoding="utf-8")
        config = self.read("config.js")
        self.assertIn('id="official-confirmation-toggle"', homepage)
        self.assertIn('id="company-confirmation-panel"', homepage)
        self.assertIn('src="./assets/company-confirmation.js"', homepage)
        self.assertIn("/v1/organization/domain-challenge", script)
        self.assertIn("/v1/organization/domain-verify", script)
        self.assertIn("domain control verified", script.lower())
        self.assertIn("does not by itself certify the legal entity", script)
        self.assertIn("if (!ENABLED || !API_BASE)", script)
        self.assertIn("window.NOTHING_IDENTITY_CONTROL_ENABLED = false", config)
        self.assertIn("No confirmation code has been issued", script)

    def test_public_pages_disclose_the_actual_prototype_boundary(self) -> None:
        homepage = self.read("index.html")
        commercial = self.read("commercial.html")
        pilot = self.read("pilot.html")
        self.assertIn("synthetic demo data", homepage)
        self.assertIn("limited test API is deployed", homepage)
        self.assertIn("are not yet enabled", homepage)
        self.assertIn("A production service is not currently offered", commercial)
        self.assertIn("production identity issuance and real customer-data processing", pilot)
        self.assertIn("are not enabled", pilot)


if __name__ == "__main__":
    unittest.main()
