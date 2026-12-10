"""Security tests 1-8 (SECURITY_REQUIREMENTS_QUOTE_FORM.md section 5) and the form states, against the real PHP handler.

Run:  .venv\\Scripts\\python.exe -I tests\\handler\\test_handler.py -v
(PHP_BIN env var selects the PHP binary; default C:\\dev\\_tools\\php84\\php.exe or php on PATH.)
"""
from __future__ import annotations

import json
import pathlib
import sys
import time
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from harness import HMAC_KEY, Harness, full_fields, short_fields  # noqa: E402

TEXT_FIELDS = ["company", "name", "pickup", "delivery"]
ALL_STRING_FIELDS = ["company", "name", "email", "phone", "pickup", "delivery"]
LEAK_MARKERS = ["php", "/dna-site", "\\dna-site", "Stack trace", "Warning:", "Fatal error", "Notice:", "on line", "public_html"]


class Base(unittest.TestCase):
    min_seconds = 0
    per_ip_hour = 1000
    site_day = 1000

    @classmethod
    def setUpClass(cls):
        cls.h = Harness(min_seconds=cls.min_seconds, per_ip_hour=cls.per_ip_hour, site_day=cls.site_day).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.h.__exit__(None, None, None)

    def setUp(self):
        self.h.reset()

    # helpers
    def send(self, fields, **kw):
        status, headers, body = self.h.post(fields, **kw)
        return status, headers, body

    def assert_json(self, result, status, ok, error=None):
        code, _, body = result
        self.assertEqual(code, status, body)
        data = json.loads(body)
        self.assertEqual(data.get("ok"), ok, body)
        if error:
            self.assertEqual(data.get("error"), error, body)

    def assert_no_leak(self, body):
        low = body.lower()
        for m in LEAK_MARKERS:
            self.assertNotIn(m.lower(), low, f"response leaks {m!r}: {body[:300]}")

    def messages(self):
        return list(self.h.state.messages)


# ---------------------------------------------------------------- states
class TestStates(Base):
    def test_success_short_json(self):
        r = self.send(short_fields(self.h.get_token()))
        self.assert_json(r, 200, True)
        msgs = self.messages()
        self.assertEqual(len(msgs), 1)
        m = msgs[0]["message"]
        self.assertEqual([x["emailAddress"]["address"] for x in m["toRecipients"]], ["sales@dnaexpressllc.com"])
        self.assertEqual([x["emailAddress"]["address"] for x in m["replyTo"]], ["maria@acme.example"])
        self.assertEqual(m["body"]["contentType"], "Text")
        self.assertEqual(m["subject"], "Website quote request (EN)")
        self.assertIn("Company: Acme Manufacturing", m["body"]["content"])
        self.assertIn("/users/web-forms%40dnaexpressllc.com/sendMail", msgs[0]["_path"])
        self.assertNotIn("ccRecipients", m)
        self.assertNotIn("bccRecipients", m)

    def test_success_full_json(self):
        r = self.send(full_fields(self.h.get_token()))
        self.assert_json(r, 200, True)
        body = self.messages()[0]["message"]["body"]["content"]
        for label in ("Service:", "Ready date:", "How often:", "Team service needed:", "Appointment required:", "Notes: Dock hours 7 to 3."):
            self.assertIn(label, body)

    def test_success_spanish_subject(self):
        r = self.send(short_fields(self.h.get_token(), lang="es"))
        self.assert_json(r, 200, True)
        self.assertEqual(self.messages()[0]["message"]["subject"], "Website quote request (ES)")

    def test_success_html_no_js(self):
        status, headers, body = self.send(short_fields(self.h.get_token()), json_mode=False)
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        self.assertIn("Your request went to our team", body)
        self.assertNotIn("Acme Manufacturing", body, "HTML response must not echo user input")
        self.assertEqual(len(self.messages()), 1)

    def test_success_html_spanish(self):
        status, _, body = self.send(short_fields(self.h.get_token(), lang="es"), json_mode=False)
        self.assertEqual(status, 200)
        self.assertIn('lang="es"', body)
        self.assertIn("Su solicitud ya le llegó", body)

    def test_failure_html(self):
        status, _, body = self.send(short_fields(self.h.get_token(), email="nope"), json_mode=False)
        self.assertEqual(status, 400)
        self.assertIn("Something went wrong", body)
        self.assertIn('<a href="mailto:sales@dnaexpressllc.com">sales@dnaexpressllc.com</a>', body)
        self.assertNotIn("[[", body)
        self.assert_no_leak(body)

    def test_no_js_without_tokens_gets_failure_page(self):
        f = short_fields("")
        f.pop("cf-turnstile-response")
        status, _, body = self.send(f, json_mode=False)
        self.assertEqual(status, 400)
        self.assertIn("Something went wrong", body)
        self.assertEqual(self.messages(), [])

    def test_validation_rules(self):
        cases = [
            dict(company=""), dict(name=""), dict(email=""), dict(pickup=""), dict(delivery=""),
            dict(company="x" * 101), dict(name="x" * 101), dict(email="a" * 250 + "@x.co"),
            dict(pickup="x" * 81), dict(delivery="x" * 81), dict(phone="555-0100 ext 4"), dict(phone="1" * 26),
            dict(form="other"), dict(lang="fr"), dict(service="truckload"),  # full-only field on short form
        ]
        for over in cases:
            with self.subTest(over=over):
                self.h.reset()
                self.assert_json(self.send(short_fields(self.h.get_token(), **over)), 400, False, "invalid")
                self.assertEqual(self.messages(), [])

    def test_full_form_rules(self):
        cases = [
            dict(service=""), dict(service="ltl"), dict(often=""), dict(often="daily"), dict(team="maybe"),
            dict(appt=""), dict(ready="2020-01-01"), dict(ready="2099-01-01"), dict(ready="2027-02-30"),
            dict(ready="12/30/2026"), dict(notes="x" * 501),
        ]
        for over in cases:
            with self.subTest(over=over):
                self.h.reset()
                self.assert_json(self.send(full_fields(self.h.get_token(), **over)), 400, False, "invalid")
        self.h.reset()
        self.assert_json(self.send(full_fields(self.h.get_token(), ready="", notes="", phone="")), 200, True)

    def test_unknown_fields_ignored_and_recipient_fixed(self):
        r = self.send(short_fields(self.h.get_token(), to="victim@evil.example", recipient="victim@evil.example",
                                   bcc="victim@evil.example"))
        self.assert_json(r, 200, True)
        m = self.messages()[0]["message"]
        self.assertEqual([x["emailAddress"]["address"] for x in m["toRecipients"]], ["sales@dnaexpressllc.com"])
        self.assertNotIn("evil", json.dumps(m))

    def test_token_endpoint(self):
        status, headers, body = self.h.request("GET", "/api/token.php")
        self.assertEqual(status, 200)
        self.assertIn("no-store", headers.get("Cache-Control", ""))
        self.assertEqual(set(json.loads(body)), {"t", "k", "w"})
        self.assertEqual(json.loads(body)["w"], self.h.limits["min_seconds"])
        status, headers, _ = self.h.request("POST", "/api/token.php", b"")
        self.assertEqual(status, 405)

    def test_half_written_runtime_files_do_not_break_quotes(self):
        # e.g. a disk-full during a write left truncated JSON behind
        for rel in ("rates/site_day.json", "graph_token.json"):
            with self.subTest(file=rel):
                self.h.reset()
                path = self.h.data_dir / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('{"day":"', encoding="utf-8")
                self.assert_json(self.send(short_fields(self.h.get_token())), 200, True)
                self.assertEqual(len(self.messages()), 1)

    def test_token_single_use(self):
        t = self.h.get_token()
        self.assert_json(self.send(short_fields(t)), 200, True)
        self.assert_json(self.send(short_fields(t)), 400, False, "invalid")
        self.assertEqual(len(self.messages()), 1)

    def test_logs_have_no_form_contents(self):
        self.send(short_fields(self.h.get_token(), company="UniqueCompanyXYZ", email="unique.person@acme.example"))
        logs = list((self.h.data_dir / "logs").glob("*.jsonl"))
        self.assertTrue(logs, "a log file should exist")
        text = "".join(p.read_text(encoding="utf-8") for p in logs)
        self.assertNotIn("UniqueCompanyXYZ", text)
        self.assertNotIn("unique.person", text)
        self.assertNotIn("127.0.0.1", text, "IP must be hashed")
        for line in text.splitlines():
            self.assertEqual(set(json.loads(line)), {"t", "ip", "result", "reason"})


# ---------------------------------------------------------------- security tests
class TestSecurity(Base):
    # Test 1
    def test_1_header_injection(self):
        r = self.send(short_fields(self.h.get_token(), email="test@x.com\r\nBcc:victim@y.com"))
        self.assert_json(r, 400, False, "invalid")
        r = self.send(short_fields(self.h.get_token(), email="test@x.com%0D%0ABcc:victim@y.com"))
        self.assert_json(r, 400, False, "invalid")
        for field in ALL_STRING_FIELDS:
            for bad in ("\r", "\n", "\r\n", "\x00", "\x0b"):
                with self.subTest(field=field, bad=repr(bad)):
                    self.h.reset()
                    value = (short_fields("")[field] or "x") + bad + "Bcc: victim@y.com"
                    self.assert_json(self.send(short_fields(self.h.get_token(), **{field: value})), 400, False, "invalid")
                    self.assertEqual(self.messages(), [])
        for field in ("notes", "ready", "service"):
            with self.subTest(field=field):
                self.h.reset()
                self.assert_json(self.send(full_fields(self.h.get_token(), **{field: "a\r\nBcc: victim@y.com"})), 400, False, "invalid")
        self.assertEqual(self.messages(), [])

    # Test 2
    def test_2_script_injection_is_inert(self):
        payloads = ["<script>alert(1)</script>", '"><img src=x onerror=alert(1)>']
        for p in payloads:
            for field in TEXT_FIELDS:
                with self.subTest(field=field, payload=p):
                    self.h.reset()
                    r = self.send(short_fields(self.h.get_token(), **{field: p[:80]}))
                    self.assert_json(r, 200, True)
                    m = self.messages()[0]["message"]
                    self.assertEqual(m["body"]["contentType"], "Text")
                    self.assertIn(p[:80], m["body"]["content"])
            with self.subTest(field="notes", payload=p):
                self.h.reset()
                self.assert_json(self.send(full_fields(self.h.get_token(), notes=p)), 200, True)
                self.assertEqual(self.messages()[0]["message"]["body"]["contentType"], "Text")
            for field in ("email", "phone"):
                with self.subTest(field=field, payload=p):
                    self.h.reset()
                    self.assert_json(self.send(short_fields(self.h.get_token(), **{field: p})), 400, False, "invalid")
            # the no-JS page never echoes it
            self.h.reset()
            _, _, body = self.send(short_fields(self.h.get_token(), company=p[:80]), json_mode=False)
            self.assertNotIn(p[:20], body)

    # Test 3
    def test_3_oversized(self):
        status, _, _ = self.h.request("POST", "/api/quote.php", b"a=" + b"x" * (1024 * 1024),
                                      {"Content-Type": "application/x-www-form-urlencoded", "Origin": self.h.origin,
                                       "Accept": "application/json"})
        self.assertEqual(status, 413)
        r = self.send(full_fields(self.h.get_token(), notes="x" * 10000))
        self.assertEqual(r[0], 413, r[2])
        r = self.send(full_fields(self.h.get_token(), notes="x" * 501))
        self.assert_json(r, 400, False, "invalid")
        self.assertEqual(self.messages(), [])

    # Test 4
    def test_4_tokens_and_origin(self):
        f = short_fields(self.h.get_token())
        f.pop("cf-turnstile-response")
        self.assert_json(self.send(f), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token(), **{"cf-turnstile-response": "bad"})), 400, False, "invalid")
        self.h.state.turnstile_success = False
        self.assert_json(self.send(short_fields(self.h.get_token())), 400, False, "invalid")
        self.h.state.turnstile_success = True
        f = short_fields("")
        f.pop("t")
        self.assert_json(self.send(f), 400, False, "invalid")
        self.assert_json(self.send(short_fields(Harness.forge_token(int(time.time()) - 10, key="c" * 64))), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token() + "x")), 400, False, "invalid")
        self.assert_json(self.send(short_fields(Harness.forge_token(int(time.time()) - 7201))), 400, False, "invalid")
        self.assert_json(self.send(short_fields(Harness.forge_token(int(time.time()) + 3600))), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token()), origin="https://evil.example"), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token()), origin="null"), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token()), origin=None), 400, False, "invalid")
        self.assert_json(self.send(short_fields(self.h.get_token()), origin=None,
                                   extra_headers={"Referer": "https://evil.example/ship/"}), 400, False, "invalid")
        self.assertEqual(self.messages(), [])
        # a valid HMAC token minted locally with the real key still works (proves the forged ones failed on the key)
        self.assert_json(self.send(short_fields(Harness.forge_token(int(time.time()) - 10, key=HMAC_KEY))), 200, True)
        # Referer fallback when the browser sends no Origin
        self.assert_json(self.send(short_fields(self.h.get_token()), origin=None,
                                   extra_headers={"Referer": self.h.origin + "/ship/"}), 200, True)

    # Test 5 (honeypot); too-fast is in TestTooFast
    def test_5_honeypot_silent_drop(self):
        self.assert_json(self.send(short_fields(self.h.get_token(), website="http://spam.example")), 200, True)
        status, _, body = self.send(short_fields(self.h.get_token(), website="x"), json_mode=False)
        self.assertEqual(status, 200)
        self.assertIn("Your request went to our team", body)
        self.assertEqual(self.messages(), [])

    # Test 7
    def test_7_methods(self):
        for method in ("GET", "PUT", "DELETE", "PATCH"):
            with self.subTest(method=method):
                status, headers, body = self.h.request(method, "/api/quote.php", b"" if method != "GET" else None)
                self.assertEqual(status, 405, body)
                self.assertIn("POST", headers.get("Allow", ""))
                self.assert_no_leak(body)

    # Test 8
    def test_8_mail_failure_is_generic(self):
        self.h.state.graph_status = 500
        r = self.send(short_fields(self.h.get_token()))
        self.assert_json(r, 502, False, "failed")
        self.assert_no_leak(r[2])
        status, headers, body = self.send(short_fields(self.h.get_token()), json_mode=False)
        self.assertEqual(status, 502)
        self.assertIn("Something went wrong", body)
        self.assert_no_leak(body)
        self.assertNotIn("X-Powered-By", headers)
        self.assertEqual(headers.get("X-Content-Type-Options"), "nosniff")


class TestServiceUrlsMustBeHttps(unittest.TestCase):
    """Outside service URLs are HTTPS only (Config::checkUrl); a config with http:// for one fails closed."""

    BAD = {
        "mail.graph_base": "http://graph.microsoft.com",
        "mail.login_base": "http://login.microsoftonline.com",
        "turnstile_verify_url": "http://challenges.cloudflare.com/turnstile/v0/siteverify",
    }

    def test_http_service_url_is_rejected(self):
        for key, url in self.BAD.items():
            with self.subTest(key=key), Harness(overrides={key: url}) as h:
                status, _, body = h.request("GET", "/api/token.php", headers={"Accept": "application/json"})
                self.assertEqual(status, 502, body)
                self.assertEqual(json.loads(body), {"ok": False, "error": "failed"})
                code, _, body = h.post(short_fields("x"))
                self.assertEqual(code, 502, body)
                self.assertEqual(h.state.messages, [])

    def test_other_bad_configs_fail_closed(self):
        for overrides in ({"mail.graph_base": "https://graph.microsoft.com/?mode=prod"},
                          {"mail.login_base": "https://login.microsoftonline.com/#x"},
                          {"limits": {"per_ip_hour": 5, "site_day": 50, "min_seconds": 7200, "token_ttl": 7200}},
                          {"limits": {"per_ip_hour": 5, "site_day": 50, "min_seconds": 61, "token_ttl": 7200}}):
            with self.subTest(overrides=overrides), Harness(overrides=overrides) as h:
                status, _, body = h.request("GET", "/api/token.php", headers={"Accept": "application/json"})
                self.assertEqual(status, 502, body)

    def test_https_service_url_is_accepted(self):
        with Harness(overrides={"mail.graph_base": "https://graph.microsoft.com"}) as h:
            status, _, body = h.request("GET", "/api/token.php")
            self.assertEqual(status, 200, body)


class TestHousekeepingCron(unittest.TestCase):
    """dna-site/housekeeping.php (hourly cron) deletes idle rate files and logs older than 30 days."""

    def test_cron_script_prunes(self):
        import os
        import subprocess
        from harness import PHP, ROOT
        with Harness() as h:
            rates = h.data_dir / "rates"
            logs = h.data_dir / "logs"
            rates.mkdir(parents=True)
            logs.mkdir(parents=True)
            old_rate = rates / ("ip-" + "a" * 64 + ".json")
            new_rate = rates / ("ip-" + "b" * 64 + ".json")
            old_log = logs / "2020-01-01.jsonl"
            today_log = logs / (time.strftime("%Y-%m-%d", time.gmtime()) + ".jsonl")
            for f in (old_rate, new_rate, old_log, today_log):
                f.write_text("{}", encoding="utf-8")
            two_hours_ago = time.time() - 7200
            os.utime(old_rate, (two_hours_ago, two_hours_ago))
            env = dict(os.environ, DNA_SITE_CONFIG=str(h.tmp / "config.php"))
            r = subprocess.run([PHP, str(ROOT / "dna-site" / "housekeeping.php")], env=env, capture_output=True, text=True, timeout=60)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertFalse(old_rate.exists())
            self.assertTrue(new_rate.exists())
            self.assertFalse(old_log.exists())
            self.assertTrue(today_log.exists())


class TestTooFast(Base):
    min_seconds = 3

    def test_5_too_fast_silent_drop(self):
        t = self.h.get_token()
        self.assert_json(self.send(short_fields(t)), 200, True)
        self.assertEqual(self.messages(), [])
        t = Harness.forge_token(int(time.time()) - 5)
        self.assert_json(self.send(short_fields(t)), 200, True)
        self.assertEqual(len(self.messages()), 1)


class TestRateLimit(Base):
    per_ip_hour = 5

    # Test 6
    def test_6_sixth_in_an_hour_is_blocked(self):
        for i in range(5):
            self.assert_json(self.send(short_fields(self.h.get_token())), 200, True)
        r = self.send(short_fields(self.h.get_token()))
        self.assert_json(r, 429, False, "rate")
        status, _, body = self.send(short_fields(self.h.get_token()), json_mode=False)
        self.assertEqual(status, 429)
        self.assertIn("Too many requests", body)
        self.assertIn('<a href="mailto:sales@dnaexpressllc.com">email us</a>', body)
        self.assertEqual(len(self.messages()), 5)


class TestSiteDay(Base):
    site_day = 2

    def test_site_wide_daily_cap(self):
        self.assert_json(self.send(short_fields(self.h.get_token())), 200, True)
        self.assert_json(self.send(short_fields(self.h.get_token())), 200, True)
        self.assert_json(self.send(short_fields(self.h.get_token())), 429, False, "rate")
        self.assertEqual(len(self.messages()), 2)


if __name__ == "__main__":
    unittest.main()
