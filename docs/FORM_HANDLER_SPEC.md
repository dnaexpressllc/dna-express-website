# Quote form handler — implementation spec

Source of the rules: DNA's `SECURITY_REQUIREMENTS_QUOTE_FORM.md` §1–3 (every rule is in scope).
Tests that define "done": `tests/handler/test_handler.py` (security tests 1–8 + form states) and
`tests/apache/test_apache.py` (security test 10 + local header check for test 9).

## Layout (mirrors the host's home directory)

```
public_html/            web root (built from src/; src/root/ is copied verbatim)
  api/quote.php         stub: require the bootstrap, run QuoteHandler
  api/token.php         stub: require the bootstrap, run TokenEndpoint
dna-site/               OUTSIDE the web root on the host (sibling of public_html)
  bootstrap.php         autoload + config load
  src/*.php             all logic (namespace DnaSite)
  config.example.php    committed; config.php is NOT (gitignored)
  generated/messages.json   written by build/build.py (user-facing messages, en + es)
  var/                  runtime data (rate limits, used tokens, logs). gitignored, created on demand
```

Stub path rule: `require dirname(__DIR__, 2) . '/dna-site/bootstrap.php';`
Config path: env `DNA_SITE_CONFIG` if set (tests), else `dirname(__FILE__) . '/config.php'` beside bootstrap.php.
Missing/invalid config → generic failure response, never a PHP error page.

PHP: **8.2 minimum** (must also run on 8.4). Extensions: curl, openssl, mbstring, json, hash. No Composer, no third-party code.
`declare(strict_types=1);` everywhere. `display_errors` forced off at runtime (`ini_set('display_errors','0')`); errors go to the error log only.

## Config (`config.example.php` returns an array)

| key | meaning |
|---|---|
| `hmac_key` | ≥ 32 random bytes (hex). Signs form tokens |
| `ip_salt` | ≥ 32 random bytes (hex). Key for HMAC-SHA256 of client IPs in rate files and logs |
| `turnstile_sitekey`, `turnstile_secret` | Cloudflare Turnstile keys. Entered by Josh on the server only |
| `turnstile_verify_url` | default `https://challenges.cloudflare.com/turnstile/v0/siteverify` (tests point it at a mock) |
| `allowed_origins` | list, default `['https://dnaexpressllc.com','https://www.dnaexpressllc.com']` |
| `mail.transport` | `graph` (only supported value) |
| `mail.tenant_id`, `mail.client_id`, `mail.client_secret`, `mail.sender` | Microsoft Graph app-only credentials; sender = DNA shared mailbox, e.g. `web-forms@dnaexpressllc.com` |
| `mail.login_base` | default `https://login.microsoftonline.com` |
| `mail.graph_base` | default `https://graph.microsoft.com` |
| `data_dir` | default `__DIR__ . '/var'` |
| `limits.per_ip_hour` (5), `limits.site_day` (50), `limits.min_seconds` (3; max 60), `limits.token_ttl` (7200) | abuse limits |

The recipient is a **code constant**: `sales@dnaexpressllc.com`. It is never read from config or the request.

## `GET /api/token.php`

- Method must be GET (else 405, `Allow: GET`).
- Response `200`, `Content-Type: application/json`, `Cache-Control: no-store`:
  `{"t":"<token>","k":"<turnstile site key>","w":<min_seconds>}` (the page waits `w` seconds plus a margin before posting)
- Token = `base64url(issued_at_unix "." random_16_bytes_hex) "." base64url(HMAC-SHA256(hmac_key, payload))`.

## `POST /api/quote.php`

Order of checks (first failure wins):

1. **Method:** not POST → `405` + `Allow: POST`.
2. **Size:** `CONTENT_LENGTH` > 10240, or the raw body read with a 10241-byte cap is > 10240 → `413`.
3. **Origin:** `Origin` header must exactly equal one of `allowed_origins`. If `Origin` is absent, the `Referer` scheme+host+port must match one. Neither → reject (`invalid`).
4. **Honeypot:** field `website` non-empty → **silent drop** (respond exactly like success, send nothing).
4b. **Per-IP rate limit** (moved here from step 8 after the Codex review): counted before any token or nonce work.
5. **Token:** field `t` must verify (constant-time compare), not be older than `token_ttl`, not be from the future (> 60 s skew). Missing/forged/expired → reject (`invalid`).
6. **Too fast:** `now - issued_at < min_seconds` → **silent drop**.
7. **Single use:** token nonce already used → reject (`invalid`); otherwise mark used (file in `data_dir/tokens/`, prune files older than `token_ttl`).
8. *(now step 4b)* **Per-IP rate limit:** count this POST for HMAC(ip_salt, REMOTE_ADDR) in the last hour; if the count *including this one* exceeds `per_ip_hour` → `429` (`rate`). Every POST that reaches this step counts. Use `flock`. Do not trust `X-Forwarded-For`.
9. **Validation** (allowlist; any failure → `invalid`):
   - Every submitted value must be a string; reject any value containing CR, LF, NUL or any other control character (`/[\x00-\x1F\x7F]/u`), and reject invalid UTF-8.
   - Unknown field names are ignored (not echoed anywhere).
   - `form` ∈ {`short`,`full`}; `lang` ∈ {`en`,`es`}.
   - `company`, `name`: required, 1–100 chars (mb_strlen, after trim).
   - `email`: required, ≤ 254, `filter_var(FILTER_VALIDATE_EMAIL)`.
   - `phone`: optional, `^[0-9+\-(). ]{0,25}$`.
   - `pickup`, `delivery`: required, 1–80 chars.
   - Full form only: `service` ∈ {`truckload`,`consolidation`}; `often` ∈ {`one-time`,`weekly`,`ongoing`,`rfp`}; `team` ∈ {`yes`,`no`}; `appt` ∈ {`yes`,`no`} (all required); `ready` optional, `Y-m-d`, a real calendar date, from yesterday to today + 1 year (timezone `America/Denver`); `notes` optional, ≤ 500 chars.
   - Short form: the full-form fields must be absent or empty.
10. **Turnstile:** POST `secret`, `response` (= field `cf-turnstile-response`), `remoteip` to `turnstile_verify_url` (curl, connect timeout 5 s, total 10 s). Anything but `"success": true` → reject (`invalid`). Network failure → `failed`.
11. **Site-wide daily limit:** if `site_day` messages were already sent today (UTC) → `429` (`rate`). Counted only when a message is actually sent.
12. **Send** via the mail transport (below). Failure → `failed` (HTTP 502). Success → `200`.

Every request that reaches step 3 writes one log line (JSON Lines, `data_dir/logs/YYYY-MM-DD.jsonl`): `{"t": ISO8601 UTC, "ip": HMAC(ip_salt, ip) first 16 hex, "result": "sent|drop|invalid|rate|failed|too_large", "reason": short code}`. **Never** log form contents. Delete log files older than 30 days on write.

### Responses

Two modes, chosen by the request's `Accept` header containing `application/json`:

- **JSON mode** (fetch from site.js): body `{"ok":true}` or `{"ok":false,"error":"invalid|rate|failed"}`; status 200 / 400 / 429 / 502 (405 and 413 also return JSON `{"ok":false,"error":"invalid"}` in this mode).
- **HTML mode** (no-JS form post): a plain page, `lang` from the validated `lang` field (default `en`), using the message strings from `generated/messages.json` (`success`, `failure`, `rate`, `back`, `title`). Same status codes. The page links `/assets/css/site.css`, has a "back" link to `/` (EN) or `/es/` (ES) plus `#quote`, and contains **no user input**.
- All responses: `X-Content-Type-Options: nosniff`, `Cache-Control: no-store`. No stack traces, file paths, PHP version or `X-Powered-By` (call `header_remove('X-Powered-By')`).
- Silent drops are indistinguishable from success in both modes.

### `generated/messages.json` schema

```json
{"en":{"title":"…","success":"…","failure":"…","rate":"…","back":"…"},
 "es":{"title":"…","success":"…","failure":"…","rate":"…","back":"…"}}
```
Messages are plain text; the PHP escapes them with `htmlspecialchars(ENT_QUOTES|ENT_SUBSTITUTE, 'UTF-8')`, then replaces each `[[text]]` with `<a href="mailto:sales@dnaexpressllc.com">text</a>` (the brackets never show).

### Mail transport: Microsoft Graph (app-only, client credentials)

1. Token: POST `{login_base}/{tenant_id}/oauth2/v2.0/token` form-encoded `client_id`, `client_secret`, `scope=https://graph.microsoft.com/.default`, `grant_type=client_credentials`. Cache the access token in `data_dir/graph_token.json` (0600) until 60 s before `expires_in`.
2. Send: POST `{graph_base}/v1.0/users/{rawurlencode(sender)}/sendMail`, `Authorization: Bearer …`, JSON:
   ```json
   {"message":{"subject":"Website quote request (EN)","body":{"contentType":"Text","content":"…"},
    "toRecipients":[{"emailAddress":{"address":"sales@dnaexpressllc.com"}}],
    "replyTo":[{"emailAddress":{"address":"<validated email>"}}]},
    "saveToSentItems":true}
   ```
   Success = HTTP 202. Anything else → failure. curl timeouts as above, TLS verification on.
3. **Subject is fixed** (`Website quote request (EN)` / `(ES)`), never built from user input. **contentType is always `Text`.**
4. Body (plain text, one `Label: value` line per field, labels in English for the sales inbox; empty optional fields shown as `-`):
   ```
   New quote request from the website (EN, short form)

   Company: …
   Name: …
   Email: …
   Phone: …
   Pickup city/state: …
   Delivery city/state: …
   [full form adds: Service, Ready date, How often, Team service needed, Appointment required, Notes]

   Reply to this email to answer the requester.
   ```
   Values are inserted as-is after validation (already free of control characters). No HTML anywhere.
