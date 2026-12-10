/* DNA Express: the site's only script. No libraries, no inline code (CSP).
   1. phone menu   2. lane map   3. notes counter + ready date   4. progressive quote-form submit (+ Turnstile)
   Everything works without it: the menu link opens via :target, the map falls back to a plain list,
   and the form posts normally to /api/quote.php. */
(function () {
  "use strict";
  var doc = document;
  doc.documentElement.classList.add("js");

  function qs(sel, root) { return (root || doc).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); }

  /* ------------------------------------------------------------------ 1. phone menu */
  (function menu() {
    var btn = qs("[data-menu-button]");
    var panel = qs("[data-menu-panel]");
    if (!btn || !panel) return;
    btn.setAttribute("role", "button");
    btn.setAttribute("aria-expanded", "false");
    function focusables() {
      return [btn].concat(qsa("a[href], button:not([disabled])", panel));
    }
    function open() {
      panel.setAttribute("data-open", "");
      btn.setAttribute("aria-expanded", "true");
      var first = qs("a[href]", panel);
      if (first) first.focus();
    }
    function close(returnFocus) {
      panel.removeAttribute("data-open");
      btn.setAttribute("aria-expanded", "false");
      if (returnFocus) btn.focus();
    }
    function isOpen() { return panel.hasAttribute("data-open"); }
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      if (isOpen()) { close(true); } else { open(); }
    });
    btn.addEventListener("keydown", function (e) {
      if (e.key === " " || e.key === "Spacebar") { e.preventDefault(); btn.click(); }
    });
    doc.addEventListener("keydown", function (e) {
      if (!isOpen()) return;
      if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); close(true); return; }
      if (e.key !== "Tab") return;
      var items = focusables();
      var first = items[0];
      var last = items[items.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (items.indexOf(doc.activeElement) === -1) { e.preventDefault(); first.focus(); }
    });
    panel.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a[href^='#']") : null;
      if (a) close(false);
    });
    window.addEventListener("resize", function () {
      if (isOpen() && window.matchMedia("(min-width: 901px)").matches) close(false);
    });
  })();

  /* ------------------------------------------------------------------ 2. lane map */
  qsa("[data-lanemap]").forEach(function (map) {
    var regions = qs("[data-lanemap-regions]", map);
    var card = qs("[data-lanemap-card]", map);
    var plain = qs("[data-lanemap-plain]", map);
    if (!regions || !card) return;
    regions.hidden = false;
    card.hidden = false;
    if (plain) plain.hidden = true;
    var hots = qsa(".hot", map);
    hots.forEach(function (h) { h.hidden = false; });
    var selected = null;

    function marks(id) { return qsa("[data-region='" + id + "']", qs(".lanemap__svg", map)); }
    function setHot(id, on) {
      marks(id).forEach(function (el) { el.classList.toggle("is-hot", on); });
      var b = qs(".region[data-region='" + id + "']", regions);
      if (b) b.classList.toggle("is-hot", on);
    }
    function select(id) {
      selected = selected === id ? null : id;
      map.classList.toggle("has-selection", selected !== null);
      qsa(".region", regions).forEach(function (b) {
        b.setAttribute("aria-pressed", b.getAttribute("data-region") === selected ? "true" : "false");
      });
      qsa("[data-region]", qs(".lanemap__svg", map)).forEach(function (el) {
        el.classList.toggle("is-selected", el.getAttribute("data-region") === selected);
      });
      qsa("[data-card]", card).forEach(function (p) {
        p.hidden = p.getAttribute("data-card") !== (selected || "none");
      });
    }
    qsa(".region", regions).forEach(function (b) {
      var id = b.getAttribute("data-region");
      b.addEventListener("click", function () { select(id); });
      b.addEventListener("mouseenter", function () { setHot(id, true); });
      b.addEventListener("mouseleave", function () { setHot(id, false); });
      b.addEventListener("focus", function () { setHot(id, true); });
      b.addEventListener("blur", function () { setHot(id, false); });
    });
    hots.forEach(function (h) {
      var id = h.getAttribute("data-region");
      h.addEventListener("click", function () { select(id); });
      h.addEventListener("mouseenter", function () { setHot(id, true); });
      h.addEventListener("mouseleave", function () { setHot(id, false); });
    });
  });

  /* ------------------------------------------------------------------ 3. notes counter + ready date */
  qsa("[data-notes]").forEach(function (ta) {
    var field = ta.parentNode;
    var counter = qs("[data-counter]", field);
    var live = qs("[data-counter-live]", field);
    var max = parseInt(ta.getAttribute("maxlength"), 10) || 500;
    var lastBucket = 0;
    function update() {
      var n = ta.value.length;
      counter.textContent = n + " / " + max;
      counter.classList.toggle("is-near", n >= 450);
      var bucket = Math.floor(n / 50);
      if (bucket !== lastBucket) { lastBucket = bucket; live.textContent = n + " / " + max; }
    }
    ta.addEventListener("input", update);
    update();
  });
  // Same calendar as the server (El Paso, America/Denver): from today to today + 1 year (PHP modify('+1 year'),
  // so Feb 29 + 1 year = Mar 1). Recomputed on focus and before every submit, so an open tab never keeps stale limits.
  function elPasoToday() {
    try {
      var s = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    } catch (err) { /* fall back to the device date */ }
    var d = new Date();
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function setReadyBounds(input) {
    var today = elPasoToday();
    var md = today.slice(5);
    input.min = today;
    input.max = (parseInt(today.slice(0, 4), 10) + 1) + "-" + (md === "02-29" ? "03-01" : md);
  }
  qsa("[data-ready-date]").forEach(function (input) {
    setReadyBounds(input);
    input.addEventListener("focus", function () { setReadyBounds(input); });
  });

  /* ------------------------------------------------------------------ 4. quote forms */
  var forms = qsa("[data-quote-form]");
  if (!forms.length) return;

  var TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  var turnstileLoading = null;
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (turnstileLoading) return turnstileLoading;
    turnstileLoading = new Promise(function (resolve, reject) {
      var s = doc.createElement("script");
      s.src = TURNSTILE_SRC;
      s.async = true;
      s.onload = function () { window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")); };
      s.onerror = function () { turnstileLoading = null; reject(new Error("turnstile")); };
      doc.head.appendChild(s);
    });
    return turnstileLoading;
  }

  /* "[[text]]" in a message = a mailto link to sales@ (built with DOM nodes, never innerHTML). */
  function setMessage(el, text) {
    while (el.firstChild) el.removeChild(el.firstChild);
    var parts = String(text).split(/\[\[|\]\]/);
    parts.forEach(function (part, i) {
      if (i % 2 === 1) {
        var a = doc.createElement("a");
        a.href = "mailto:sales@dnaexpressllc.com";
        a.textContent = part;
        el.appendChild(a);
      } else if (part) {
        el.appendChild(doc.createTextNode(part));
      }
    });
  }

  forms.forEach(function (form) {
    form.setAttribute("novalidate", "");
    var lang = (qs("input[name='lang']", form) || {}).value || "en";
    var tokenInput = qs("input[name='t']", form);
    var slot = qs("[data-turnstile]", form);
    var body = qs("[data-form-body]", form);
    var errorBox = qs("[data-form-error]", form);
    var successBox = qs("[data-form-success]", form);
    var submit = qs("[data-submit]", form);
    var submitLabel = qs("[data-submit-label]", form);
    var submitText = submitLabel.textContent;
    var widgetId = null;
    var widgetPromise = null;
    var tokenPromise = null;
    var tokenAt = 0;
    var tokenPending = false;
    // The server silently drops posts sent sooner than its min_seconds after the token was issued (bot check).
    // token.php returns that value as "w"; wait it out plus a margin. 3.5 s until the first token arrives.
    var minWaitMs = 3500;
    // The server accepts a token for 2 hours; refresh well before that.
    var TOKEN_MAX_AGE_MS = 110 * 60 * 1000;
    var STEP_TIMEOUT_MS = 15000;
    // Longer than the server's worst case (lock wait + Turnstile + Microsoft login + Graph, each time-limited),
    // so a slow-but-successful send is never shown as a failure (which could lead to a duplicate retry).
    var POST_TIMEOUT_MS = 60000;
    var attemptSeq = 0;

    function withTimeout(promise, ms) {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { reject(new Error("timeout")); }, ms);
        promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (err) { clearTimeout(timer); reject(err); });
      });
    }
    function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

    // One owner for the form token: each refresh replaces tokenPromise; an older response never overwrites a newer one.
    function refreshToken() {
      // The deadline covers the whole response, body included, so a stalled body can never hold the submit.
      var p = withTimeout(fetch("/api/token.php", { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then(function (r) { if (!r.ok) throw new Error("token"); return r.json(); }), STEP_TIMEOUT_MS)
        .then(function (data) {
          if (tokenPromise === p) {
            tokenInput.value = data.t || "";
            tokenAt = Date.now();
            if (typeof data.w === "number" && data.w >= 0) minWaitMs = Math.min(data.w, 60) * 1000 + 500;
            tokenPending = false;
          }
          return data.k || "";
        });
      tokenPromise = p;
      tokenPending = true;
      p.catch(function () { if (tokenPromise === p) { tokenPromise = null; tokenPending = false; } });
      return p;
    }
    function currentToken() {
      var p = tokenPromise || refreshToken();
      return p.then(function (sitekey) { return tokenPromise && tokenPromise !== p ? currentToken() : sitekey; });
    }
    function ensureWidget(sitekey) {
      if (!sitekey) return Promise.resolve(null);
      if (!widgetPromise) {
        widgetPromise = withTimeout(loadTurnstile(), STEP_TIMEOUT_MS).then(function (ts) {
          widgetId = ts.render(slot, {
            sitekey: sitekey,
            appearance: "interaction-only",
            language: lang,
            "refresh-expired": "auto"
          });
          return widgetId;
        });
        widgetPromise.catch(function () { widgetPromise = null; });
      }
      return widgetPromise;
    }
    function prepare() { return currentToken().then(ensureWidget); }
    function warm() { prepare().catch(function () { /* the submit retries */ }); }
    // Start the token + bot check early: when the form comes near the screen, or on first focus.
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); warm(); }
      }, { rootMargin: "400px 0px" });
      io.observe(form);
    }
    form.addEventListener("focusin", warm);

    function turnstileResponse(timeoutMs) {
      return new Promise(function (resolve) {
        var waited = 0;
        (function poll() {
          var v = widgetId !== null && window.turnstile ? window.turnstile.getResponse(widgetId) : "";
          if (v || waited >= timeoutMs) { resolve(v || ""); return; }
          waited += 250;
          setTimeout(poll, 250);
        })();
      });
    }
    // Resolves once the newest token is old enough for the server and not too old (e.g. after the device slept).
    function sendableToken() {
      return currentToken().then(function () {
        if (Date.now() - tokenAt > TOKEN_MAX_AGE_MS) { refreshToken(); return sendableToken(); }
        var wait = minWaitMs - (Date.now() - tokenAt);
        return wait > 0 ? delay(wait).then(sendableToken) : null;
      });
    }

    /* ---- validation (messages from data-err; server re-checks everything) ---- */
    var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    function showError(control, errEl, text, group) {
      var targets = group ? qsa("input[type='radio']", group) : [control];
      targets.forEach(function (c) {
        c.setAttribute("aria-invalid", "true");
        c.setAttribute("aria-describedby", errEl.id);
      });
      if (group) group.setAttribute("aria-invalid", "true");
      qs("span", errEl).textContent = text;
      errEl.hidden = false;
    }
    function clearError(control) {
      var group = control.type === "radio" ? control.closest("fieldset") : null;
      var targets = group ? qsa("input[type='radio']", group) : [control];
      targets.forEach(function (c) { c.removeAttribute("aria-invalid"); if (c.getAttribute("aria-describedby") && c.getAttribute("aria-describedby").slice(-4) === "-err") c.removeAttribute("aria-describedby"); });
      if (group) group.removeAttribute("aria-invalid");
      var errEl = doc.getElementById((group ? group.id.replace(/-group$/, "") : control.id) + "-err");
      if (errEl) errEl.hidden = true;
    }
    function validate() {
      var firstBad = null;
      qsa("[data-ready-date]", form).forEach(setReadyBounds);
      qsa("input[required]:not([type='radio']):not([type='hidden'])", form).forEach(function (input) {
        var v = input.value.trim();
        var max = parseInt(input.getAttribute("maxlength"), 10) || 1000;
        var bad = !v || v.length > max || (input.type === "email" && !EMAIL_RE.test(v));
        var errEl = doc.getElementById(input.id + "-err");
        if (bad && errEl) {
          showError(input, errEl, input.getAttribute("data-err") || "", null);
          if (!firstBad) firstBad = input;
        } else {
          clearError(input);
        }
      });
      var nativeBad = null;
      qsa("input:not([required]):not([type='radio']):not([type='hidden'])", form).forEach(function (input) {
        if (input.name === "website") return;
        if (input.value && !input.checkValidity()) {
          input.setAttribute("aria-invalid", "true");
          if (!firstBad) { firstBad = input; nativeBad = input; }
        } else if (input.getAttribute("aria-invalid") === "true") {
          input.removeAttribute("aria-invalid");
        }
      });
      if (nativeBad) { nativeBad.focus(); nativeBad.reportValidity(); }
      qsa("fieldset.chips", form).forEach(function (group) {
        var checked = qs("input[type='radio']:checked", group);
        var errEl = doc.getElementById(group.id.replace(/-group$/, "") + "-err");
        var first = qs("input[type='radio']", group);
        if (!checked) {
          showError(first, errEl, group.getAttribute("data-err") || "", group);
          if (!firstBad) firstBad = first;
        } else {
          clearError(first);
        }
      });
      return firstBad;
    }
    form.addEventListener("input", function (e) {
      if (e.target.getAttribute && e.target.getAttribute("aria-invalid") === "true") clearError(e.target);
    });
    form.addEventListener("change", function (e) {
      if (e.target.type === "radio") clearError(e.target);
    });

    function setSending(on) {
      submit.disabled = on;
      if (on) { submit.setAttribute("aria-busy", "true"); submitLabel.textContent = form.getAttribute("data-msg-sending"); }
      else { submit.removeAttribute("aria-busy"); submitLabel.textContent = submitText; }
    }
    function showFailure(kind) {
      setSending(false);
      setMessage(errorBox, form.getAttribute(kind === "rate" ? "data-msg-rate" : "data-msg-failure"));
      errorBox.hidden = false;
    }
    function fail(kind) {
      showFailure(kind);
      // Tokens are single use: get a fresh one and a fresh bot check for the next try.
      if (widgetId !== null && window.turnstile) { try { window.turnstile.reset(widgetId); } catch (err) { /* ignore */ } }
      refreshToken().catch(function () { /* the next submit retries */ });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      errorBox.hidden = true;
      var firstBad = validate();
      if (firstBad) { firstBad.focus(); return; }
      setSending(true);
      // Only one outcome per attempt; a late callback from an earlier attempt or after a timeout changes nothing.
      var attempt = ++attemptSeq;
      var done = false;
      function finish(fn) { if (done || attempt !== attemptSeq) return; done = true; fn(); }
      // Join a token request already in flight; replace only a missing or too-old token.
      if (!tokenPending && (!tokenInput.value || Date.now() - tokenAt > TOKEN_MAX_AGE_MS)) refreshToken();
      // Order: token old enough -> fresh Turnstile response -> post, so the Turnstile response (valid 300 s)
      // is read just before sending and can never expire during the minimum wait.
      prepare().then(sendableToken).then(function () { return turnstileResponse(STEP_TIMEOUT_MS); }).then(function (tsToken) {
        if (!tsToken) {
          // The bot check is not finished (or could not load). Do not spend the form token or the hourly allowance.
          finish(function () { showFailure("failed"); });
          return null;
        }
        return Promise.resolve().then(function () {
          var data = new URLSearchParams();
          new FormData(form).forEach(function (value, key) {
            if (typeof value !== "string") return;
            // Line breaks are rejected by the server (security spec 2.2); notes become one line.
            data.append(key, key === "notes" ? value.replace(/\s*[\r\n]+\s*/g, " ") : value);
          });
          data.set("cf-turnstile-response", tsToken);
          var ctrl = typeof AbortController === "function" ? new AbortController() : null;
          var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, POST_TIMEOUT_MS);
          return withTimeout(fetch(form.getAttribute("action"), {
            method: "POST",
            credentials: "same-origin",
            headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
            body: data.toString(),
            signal: ctrl ? ctrl.signal : undefined
          }).then(function (r) {
            return r.json().catch(function () { return { ok: false, error: "failed" }; }).then(function (j) {
              clearTimeout(timer);
              finish(function () {
                if (r.ok && j.ok) {
                  body.hidden = true;
                  successBox.hidden = false;
                  successBox.focus();
                } else {
                  fail(j.error === "rate" || r.status === 429 ? "rate" : "failed");
                }
              });
            });
          }), POST_TIMEOUT_MS + 1000);
        });
      }).catch(function () { finish(function () { fail("failed"); }); });
    });
  });
})();
