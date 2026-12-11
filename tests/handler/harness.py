"""Test harness for the PHP quote handler.

Starts:
  * a mock Microsoft Graph + Turnstile server (records every message = the local mail catcher)
  * PHP's built-in web server on public_html/, with DNA_SITE_CONFIG pointing at a temp config

Used by tests/handler/test_handler.py and by the Playwright e2e run (python -I tests/handler/harness.py serve).
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import pathlib
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public_html"
PHP = os.environ.get("PHP_BIN") or shutil.which("php") or r"C:\dev\_tools\php84\php.exe"

HMAC_KEY = "a" * 64
IP_SALT = "b" * 64
SITEKEY = "1x00000000000000000000AA"  # Cloudflare's public always-pass TEST site key


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class MockState:
    def __init__(self) -> None:
        self.messages: list[dict] = []
        self.turnstile_calls: list[dict] = []
        self.turnstile_success = True
        self.graph_status = 202
        self.token_calls = 0
        self.lock = threading.Lock()

    def reset(self) -> None:
        with self.lock:
            self.messages.clear()
            self.turnstile_calls.clear()
            self.turnstile_success = True
            self.graph_status = 202
            self.token_calls = 0


def make_mock_handler(state: MockState):
    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):  # quiet
            pass

        def _body(self) -> bytes:
            n = int(self.headers.get("Content-Length") or 0)
            return self.rfile.read(n)

        def _send(self, code: int, obj: dict | None = None) -> None:
            data = json.dumps(obj or {}).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):  # noqa: N802
            body = self._body()
            if self.path.endswith("/siteverify"):
                form = urllib.parse.parse_qs(body.decode())
                with state.lock:
                    state.turnstile_calls.append(form)
                    ok = state.turnstile_success and form.get("response", [""])[0] not in ("", "bad")
                return self._send(200, {"success": ok, "hostname": "127.0.0.1"})
            if self.path.endswith("/oauth2/v2.0/token"):
                with state.lock:
                    state.token_calls += 1
                return self._send(200, {"access_token": "test-access-token", "expires_in": 3600, "token_type": "Bearer"})
            if "/sendMail" in self.path:
                if self.headers.get("Authorization") != "Bearer test-access-token":
                    return self._send(401, {"error": "auth"})
                with state.lock:
                    status = state.graph_status
                    if status == 202:
                        msg = json.loads(body)
                        msg["_path"] = self.path
                        state.messages.append(msg)
                self.send_response(status)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return None
            return self._send(404, {"error": "not found"})

    return H


class Harness:
    """Mock services + PHP server. Use as a context manager."""

    def __init__(self, min_seconds: int = 0, per_ip_hour: int = 5, site_day: int = 50, overrides: dict | None = None) -> None:
        self.overrides = overrides or {}
        self.state = MockState()
        self.tmp = pathlib.Path(tempfile.mkdtemp(prefix="dna-handler-"))
        self.data_dir = self.tmp / "var"
        self.mock_port = free_port()
        self.php_port = int(os.environ.get("DNA_PHP_PORT") or 0) or free_port()
        self.base = f"http://127.0.0.1:{self.php_port}"
        self.origin = self.base
        self.limits = {"per_ip_hour": per_ip_hour, "site_day": site_day, "min_seconds": min_seconds, "token_ttl": 7200}
        self._mock = None
        self._php = None

    # ---------- lifecycle ----------
    def write_config(self) -> pathlib.Path:
        mock = f"http://127.0.0.1:{self.mock_port}"
        cfg = {
            "hmac_key": HMAC_KEY,
            "ip_salt": IP_SALT,
            "turnstile_sitekey": SITEKEY,
            "turnstile_secret": "test-secret",
            "turnstile_verify_url": f"{mock}/turnstile/v0/siteverify",
            "allowed_origins": [self.origin, "https://dnaexpressllc.com"],
            "mail": {
                "transport": "graph",
                "tenant_id": "test-tenant",
                "client_id": "test-client",
                "client_secret": "test-client-secret",
                "sender": "web-forms@dnaexpressllc.com",
                "login_base": mock,
                "graph_base": mock,
            },
            "data_dir": str(self.data_dir),
            "limits": self.limits,
        }
        for key, value in self.overrides.items():  # dotted keys, e.g. "mail.graph_base"
            target = cfg
            *parents, last = key.split(".")
            for part in parents:
                target = target[part]
            target[last] = value
        path = self.tmp / "config.php"
        # Escape-safe: the PHP config just loads JSON written beside it.
        (self.tmp / "config.json").write_text(json.dumps(cfg), encoding="utf-8")
        path.write_text("<?php\nreturn json_decode(file_get_contents(__DIR__ . '/config.json'), true);\n", encoding="utf-8")
        return path

    def __enter__(self) -> "Harness":
        self._mock = ThreadingHTTPServer(("127.0.0.1", self.mock_port), make_mock_handler(self.state))
        threading.Thread(target=self._mock.serve_forever, daemon=True).start()
        cfg = self.write_config()
        env = dict(os.environ, DNA_SITE_CONFIG=str(cfg))
        self._php = subprocess.Popen(
            [PHP, "-d", "display_errors=0", "-d", "log_errors=1", "-d", f"error_log={self.tmp / 'php-error.log'}",
             "-S", f"127.0.0.1:{self.php_port}", "-t", str(PUBLIC)],
            cwd=str(PUBLIC), env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        for _ in range(100):
            try:
                socket.create_connection(("127.0.0.1", self.php_port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        return self

    def __exit__(self, *exc) -> None:
        if self._php:
            self._php.terminate()
            self._php.wait(timeout=10)
        if self._mock:
            self._mock.shutdown()
        shutil.rmtree(self.tmp, ignore_errors=True)

    def reset(self) -> None:
        self.state.reset()
        shutil.rmtree(self.data_dir, ignore_errors=True)

    # ---------- helpers ----------
    def request(self, method: str, path: str, body: bytes | None = None, headers: dict | None = None):
        req = urllib.request.Request(self.base + path, data=body, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, dict(r.headers), r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read().decode("utf-8", "replace")

    def get_token(self) -> str:
        status, _, body = self.request("GET", "/api/token.php")
        assert status == 200, (status, body)
        data = json.loads(body)
        assert data["k"] == SITEKEY
        return data["t"]

    @staticmethod
    def forge_token(issued_at: int, key: str = HMAC_KEY) -> str:
        payload = f"{issued_at}.{os.urandom(16).hex()}".encode()
        sig = hmac.new(key.encode(), payload, hashlib.sha256).digest()
        b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
        return f"{b64(payload)}.{b64(sig)}"

    def post(self, fields: dict, json_mode: bool = True, origin: str | None = "default", extra_headers: dict | None = None):
        headers = {"Content-Type": "application/x-www-form-urlencoded"}
        if json_mode:
            headers["Accept"] = "application/json"
        if origin == "default":
            headers["Origin"] = self.origin
        elif origin is not None:
            headers["Origin"] = origin
        headers.update(extra_headers or {})
        body = urllib.parse.urlencode(fields).encode()
        return self.request("POST", "/api/quote.php", body, headers)


def short_fields(token: str, **over) -> dict:
    f = {
        "form": "short", "lang": "en", "company": "Acme Manufacturing", "name": "Maria Lopez",
        "email": "maria@acme.example", "phone": "+1 (915) 555-0100", "pickup": "El Paso, TX",
        "delivery": "Detroit, MI", "website": "", "t": token, "cf-turnstile-response": "ok-token",
    }
    f.update(over)
    return f


def full_fields(token: str, **over) -> dict:
    f = short_fields(token, form="full")
    f.update({"service": "truckload", "ready": time.strftime("%Y-%m-%d"), "often": "weekly",
              "team": "yes", "appt": "no", "notes": "Dock hours 7 to 3."})
    f.update(over)
    return f


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "serve":
    # For Playwright: run until killed; print the base URL and the mock catcher port.
    sys.stdout.reconfigure(encoding="utf-8")
    min_s = int(os.environ.get("DNA_MIN_SECONDS", "0"))
    with Harness(min_seconds=min_s, per_ip_hour=int(os.environ.get("DNA_PER_IP", "1000"))) as h:
        print(json.dumps({"base": h.base, "mock": f"http://127.0.0.1:{h.mock_port}"}), flush=True)

        # Expose the catcher over a tiny control API on the mock server's sibling port.
        class Ctl(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def do_GET(self):  # noqa: N802
                if self.path == "/messages":
                    data = json.dumps(h.state.messages).encode()
                elif self.path.startswith("/set?"):
                    q = urllib.parse.parse_qs(self.path[5:])
                    if "graph" in q:
                        h.state.graph_status = int(q["graph"][0])
                    if "turnstile" in q:
                        h.state.turnstile_success = q["turnstile"][0] == "1"
                    if "reset" in q:
                        h.reset()
                    if "sitekey" in q:
                        # PHP re-reads config.json on every request, so this switches the Turnstile key live.
                        cfg_path = h.tmp / "config.json"
                        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
                        cfg["turnstile_sitekey"] = q["sitekey"][0]
                        cfg_path.write_text(json.dumps(cfg), encoding="utf-8")
                    data = b"{}"
                else:
                    data = b"{}"
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        ctl_port = int(os.environ.get("DNA_CTL_PORT", "8799"))
        ThreadingHTTPServer(("127.0.0.1", ctl_port), Ctl).serve_forever()
