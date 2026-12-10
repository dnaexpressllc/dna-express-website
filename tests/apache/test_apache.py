"""Security test 10 (config/.git/backups by URL -> 403/404), a local run of test 9 (headers), 404 routing
and the 10 KB body limit, against a real Apache 2.4 serving public_html/ with its .htaccess files.

Run in CI (see .github/workflows/ci.yml):  DNA_APACHE_BASE=http://127.0.0.1:8080 python -I tests/apache/test_apache.py
The CI job also plants decoy files (.git/config, .env, *.bak, extra .php, an index-less folder) to prove they are blocked.
"""
from __future__ import annotations

import os
import unittest
import urllib.error
import urllib.request

BASE = os.environ.get("DNA_APACHE_BASE", "http://127.0.0.1:8080")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: D401
        return None


OPENER = urllib.request.build_opener(NoRedirect)


def fetch(path: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None):
    req = urllib.request.Request(BASE + path, data=body, method=method, headers=headers or {})
    try:
        with OPENER.open(req, timeout=20) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read().decode("utf-8", "replace")


class TestBlockedFiles(unittest.TestCase):
    """Security test 10."""

    BLOCKED = [
        "/.git/config", "/.git/HEAD", "/.env", "/.htaccess", "/api/.htaccess", "/.DS_Store",
        "/index.html.bak", "/index.html~", "/backup.zip", "/notes.md", "/config.php", "/test.php",
        "/api/config.php", "/api/quote.php.bak", "/api/quote.phps", "/dna-site/config.php",
        "/dna-site/config.example.php", "/dna-site/housekeeping.php", "/README.md", "/package.json", "/composer.json", "/.well-known/../.env",
        "/assets/fonts/OFL.txt.bak", "/empty-folder/", "/test.PHP", "/test.php.txt", "/test.php5", "/api/QUOTE.PHP",
    ]

    def test_10_blocked(self):
        for path in self.BLOCKED:
            with self.subTest(path=path):
                status, headers, body = fetch(path)
                self.assertIn(status, (403, 404), f"{path} -> {status}")
                self.assertNotIn("Index of", body)
                self.assertNotIn("hmac_key", body)
                self.assertNotIn("[core]", body)


class TestHeaders(unittest.TestCase):
    """Local run of security test 9 (the live-host run is in the step-8 checklist)."""

    def test_9_headers_on_pages(self):
        for path in ("/", "/es/", "/ship/", "/404.html", "/assets/css/site.css", "/no-such-page"):
            with self.subTest(path=path):
                _, h, _ = fetch(path)
                csp = h.get("content-security-policy", "")
                self.assertIn("default-src 'self'", csp)
                self.assertIn("script-src 'self' https://challenges.cloudflare.com", csp)
                self.assertNotIn("unsafe-inline", csp)
                self.assertNotIn("unsafe-eval", csp)
                self.assertIn("frame-ancestors 'none'", csp)
                self.assertEqual(h.get("x-content-type-options"), "nosniff")
                self.assertEqual(h.get("referrer-policy"), "strict-origin-when-cross-origin")
                self.assertIn("camera=()", h.get("permissions-policy", ""))
                self.assertIn("geolocation=()", h.get("permissions-policy", ""))
                self.assertIn("microphone=()", h.get("permissions-policy", ""))
                self.assertNotIn("x-powered-by", h)

    def test_no_directory_listing(self):
        for path in ("/assets/", "/assets/fonts/", "/api/"):
            with self.subTest(path=path):
                status, _, body = fetch(path)
                self.assertIn(status, (403, 404))
                self.assertNotIn("Index of", body)


class TestRouting(unittest.TestCase):
    def test_404_english(self):
        status, _, body = fetch("/no-such-page/")
        self.assertEqual(status, 404)
        self.assertIn("That page isn", body)
        self.assertIn('lang="en"', body)

    def test_404_spanish(self):
        status, _, body = fetch("/es/no-existe/")
        self.assertEqual(status, 404)
        self.assertIn("Esta página no existe.", body)
        self.assertIn('lang="es"', body)

    def test_pages_200(self):
        for path in ("/", "/ship/", "/drive/", "/about/", "/contact/", "/privacy/", "/es/", "/es/fletes/",
                     "/es/operadores/", "/es/nosotros/", "/es/contacto/", "/es/privacidad/", "/robots.txt",
                     "/sitemap.xml", "/site.webmanifest", "/favicon.svg"):
            with self.subTest(path=path):
                status, _, _ = fetch(path)
                self.assertEqual(status, 200)

    def test_font_mime(self):
        _, h, _ = fetch("/assets/fonts/barlow-400.woff2")
        self.assertEqual(h.get("content-type"), "font/woff2")


class TestEndpoints(unittest.TestCase):
    def test_7_get_quote_is_405(self):
        status, h, body = fetch("/api/quote.php")
        self.assertEqual(status, 405)
        self.assertIn("POST", h.get("allow", ""))
        self.assertNotIn("PHP", body)

    def test_3_body_over_10kb_refused_by_apache(self):
        status, _, _ = fetch("/api/quote.php", "POST", b"a=" + b"x" * 20000,
                             {"Content-Type": "application/x-www-form-urlencoded"})
        self.assertEqual(status, 413)

    def test_token_endpoint(self):
        status, h, body = fetch("/api/token.php")
        self.assertEqual(status, 200, body)
        self.assertIn("application/json", h.get("content-type", ""))
        self.assertIn("no-store", h.get("cache-control", ""))


if __name__ == "__main__":
    unittest.main(verbosity=2)
