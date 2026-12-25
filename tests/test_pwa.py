from __future__ import annotations

import json
import re
import struct
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


class PwaSmokeTests(unittest.TestCase):
    def test_manifest_has_installability_fields_and_generated_icons(self):
        manifest = json.loads((SITE / "manifest.webmanifest").read_text(encoding="utf-8"))
        self.assertEqual(manifest["short_name"], "VERQIVIA")
        self.assertEqual(manifest["display"], "standalone")
        self.assertFalse(manifest["prefer_related_applications"])
        self.assertTrue(manifest["start_url"].startswith("./"))
        self.assertTrue(manifest["scope"].startswith("./"))

        png_icons = [item for item in manifest["icons"] if item.get("type") == "image/png"]
        self.assertTrue(any(item.get("sizes") == "192x192" for item in png_icons))
        self.assertTrue(any(item.get("sizes") == "512x512" for item in png_icons))
        for icon in png_icons:
            path = SITE / icon["src"].removeprefix("./")
            data = path.read_bytes()
            self.assertTrue(data.startswith(b"\x89PNG\r\n\x1a\n"), f"Invalid PNG: {path}")
            width, height = struct.unpack(">II", data[16:24])
            expected = int(icon["sizes"].split("x", maxsplit=1)[0])
            self.assertEqual((width, height), (expected, expected))

    def test_public_pages_reference_manifest_and_registration(self):
        pages = [p for p in SITE.glob("*.html") if p.name != "offline.html"]
        self.assertTrue(pages)
        for path in pages:
            html = path.read_text(encoding="utf-8")
            with self.subTest(page=path.name):
                self.assertIn('rel="manifest" href="./manifest.webmanifest"', html)
                self.assertIn('src="./assets/pwa-register.js"', html)
                self.assertIn('name="theme-color"', html)
                self.assertIn('rel="apple-touch-icon"', html)

    def test_install_banner_has_android_iphone_and_generic_platform_identity(self):
        register = (SITE / "assets" / "pwa-register.js").read_text(encoding="utf-8")
        styles = (SITE / "assets" / "pwa.css").read_text(encoding="utf-8")
        self.assertIn("isAppleMobile", register)
        self.assertIn("isAndroid", register)
        self.assertIn("Add VERQIVIA to iPhone", register)
        self.assertIn("Install VERQIVIA on Android", register)
        self.assertIn("pwa-android-icon", register)
        self.assertIn("pwa-iphone-icon", register)
        self.assertIn("beforeinstallprompt", register)
        self.assertIn("Add to Home Screen", register)
        self.assertIn(".pwa-platform-android", styles)
        self.assertIn(".pwa-platform-iphone", styles)

    def test_offline_page_never_claims_to_verify_cached_records(self):
        offline = (SITE / "offline.html").read_text(encoding="utf-8").lower()
        self.assertIn("cannot refresh the current verification record", offline)
        self.assertIn("are not cached for offline use", offline)
        self.assertIn('http-equiv="content-security-policy"', offline.lower())

    def test_service_worker_only_runtime_caches_static_assets_and_uses_offline_shell(self):
        worker = (SITE / "service-worker.js").read_text(encoding="utf-8")
        allowlist = next(line for line in worker.splitlines() if "STATIC_ASSET_PATTERN =" in line)
        self.assertIn("css|js|mjs|svg|png|ico|webmanifest|woff2?", allowlist)
        self.assertNotRegex(allowlist.lower(), re.compile(r"html|json"))
        self.assertIn('if (request.mode === "navigate")', worker)
        self.assertIn('return await fetch(request, { cache: "no-store" });', worker)
        self.assertIn("cache.put(request, response.clone())", worker)
        self.assertIn("const relativePath = url.pathname.slice(basePath.length);", worker)


if __name__ == "__main__":
    unittest.main()
