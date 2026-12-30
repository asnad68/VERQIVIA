#!/usr/bin/env python3
"""Check that VERQIVIA's public-site SEO metadata matches the custom domain."""
from __future__ import annotations

import json
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

SITE = Path("site")
CANONICAL_ROOT = "https://verqivia.ir"
SITEMAP_NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


class MetadataParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.canonical_urls: list[str] = []
        self.og_urls: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key.lower(): (value or "") for key, value in attrs}
        if tag.lower() == "link" and "canonical" in values.get("rel", "").lower().split():
            self.canonical_urls.append(values.get("href", ""))
        if tag.lower() == "meta" and values.get("property", "").lower() == "og:url":
            self.og_urls.append(values.get("content", ""))


def main() -> int:
    failures: list[str] = []
    sitemap_path = SITE / "sitemap.xml"
    robots_path = SITE / "robots.txt"

    try:
        sitemap = ET.parse(sitemap_path).getroot()
    except (OSError, ET.ParseError) as exc:
        print(f"FAIL: cannot parse {sitemap_path}: {exc}")
        return 1

    urls = [node.text.strip() for node in sitemap.findall(f".//{SITEMAP_NS}loc") if node.text and node.text.strip()]
    if not urls:
        failures.append("sitemap.xml contains no loc entries")
    if len(urls) != len(set(urls)):
        failures.append("sitemap.xml contains duplicate URLs")

    for url in urls:
        if not url.startswith(CANONICAL_ROOT + "/"):
            failures.append(f"sitemap URL is not on the canonical domain: {url}")
            continue

        route = url[len(CANONICAL_ROOT):]
        relative_path = "index.html" if route in ("", "/") else route.lstrip("/")
        file_path = SITE / relative_path
        if not file_path.is_file():
            failures.append(f"sitemap URL has no published file: {url} -> {file_path}")
            continue

        parser = MetadataParser()
        try:
            parser.feed(file_path.read_text(encoding="utf-8"))
        except OSError as exc:
            failures.append(f"cannot read {file_path}: {exc}")
            continue

        if parser.canonical_urls != [url]:
            failures.append(
                f"{relative_path} must have exactly one canonical URL matching its sitemap entry; "
                f"found {parser.canonical_urls!r}, expected {url!r}"
            )
        if parser.og_urls and parser.og_urls != [url]:
            failures.append(f"{relative_path} og:url does not match canonical URL: {parser.og_urls!r}")

    try:
        robots = robots_path.read_text(encoding="utf-8")
    except OSError as exc:
        failures.append(f"cannot read {robots_path}: {exc}")
        robots = ""

    if f"Sitemap: {CANONICAL_ROOT}/sitemap.xml" not in robots.splitlines():
        failures.append("robots.txt must declare the absolute custom-domain sitemap URL")
    for private_path in ("/portal.html", "/company-review.html"):
        if f"Disallow: {private_path}" not in robots.splitlines():
            failures.append(f"robots.txt must disallow {private_path}")
    if "/VERQIVIA/" in robots or "asnad68.github.io" in robots:
        failures.append("robots.txt still contains the legacy GitHub Pages base path or host")

    try:
        manifest = json.loads((SITE / "manifest.webmanifest").read_text(encoding="utf-8"))
        if not str(manifest.get("start_url", "")).startswith("./"):
            failures.append("PWA start_url must remain relative to support the custom domain")
        if not str(manifest.get("scope", "")).startswith("./"):
            failures.append("PWA scope must remain relative to support the custom domain")
    except (OSError, json.JSONDecodeError) as exc:
        failures.append(f"cannot parse manifest.webmanifest: {exc}")

    homepage = (SITE / "index.html").read_text(encoding="utf-8")
    if 'href="./verify.html?id=NTH-000001">Explore the synthetic demo' not in homepage:
        failures.append("homepage's primary demo CTA must point to the clearly labelled synthetic record")
    if "Explore the SpaceX public-source demo" in homepage:
        failures.append("homepage must not promote the unaffiliated SpaceX research record as the default demo")

    if failures:
        print("VERQIVIA site contract check: FAILED")
        for failure in failures:
            print(f" - {failure}")
        return 1

    print(f"VERQIVIA site contract check: PASSED ({len(urls)} sitemap URLs, canonical domain {CANONICAL_ROOT})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
