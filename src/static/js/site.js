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
  qsa("[data-ready-date]").forEach(function (input) {
    function iso(d) {
      return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
    }
    var today = new Date();
    // One day inside the server's limit (today + 1 year in El Paso time), so time zones never cause a rejection.
    var max = new Date(today.getFullYear() + 1, today.getMonth(), today.getDate() - 1);
    input.min = iso(today);
    input.max = iso(max);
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
    var prepared = null;
    var tokenAt = 0;
    // The server silently drops posts sent < 3 s after the token was issued (bot check), so never post earlier.
    var MIN_WAIT_MS = 3500;

    function fetchToken() {
      return fetch("/api/token.php", { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then(function (r) { if (!r.ok) throw new Error("token"); return r.json(); })
        .then(function (data) { tokenInput.value = data.t || ""; tokenAt = Date.now(); return data.k || ""; });
    }
    function prepare() {
      if (prepared) return prepared;
      prepared = fetchToken().then(function (sitekey) {
        if (!sitekey) return null;
        return loadTurnstile().then(function (ts) {
          widgetId = ts.render(slot, {
            sitekey: sitekey,
            appearance: "interaction-only",
            language: lang,
            "refresh-expired": "auto"
          });
          return widgetId;
        });
      }).catch(function () { prepared = null; return null; });
      return prepared;
    }
    // Start the token + bot check early: when the form comes near the screen, or on first focus.
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); prepare(); }
      }, { rootMargin: "400px 0px" });
      io.observe(form);
    }
    form.addEventListener("focusin", prepare);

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
    function fail(kind) {
      setSending(false);
      setMessage(errorBox, form.getAttribute(kind === "rate" ? "data-msg-rate" : "data-msg-failure"));
      errorBox.hidden = false;
      // Tokens are single use: get a fresh one and a fresh bot check for the next try.
      prepared = null;
      if (widgetId !== null && window.turnstile) { try { window.turnstile.reset(widgetId); } catch (err) { /* ignore */ } }
      fetchToken().catch(function () { /* the next submit retries */ });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      errorBox.hidden = true;
      var firstBad = validate();
      if (firstBad) { firstBad.focus(); return; }
      setSending(true);
      var ready = (prepared || prepare()).then(function () {
        return tokenInput.value ? null : fetchToken();
      }).then(function () { return turnstileResponse(15000); });
      ready.then(function (tsToken) {
        if (!tsToken) {
          // The bot check is not finished (or could not load). Do not spend the form token or the hourly allowance.
          setSending(false);
          setMessage(errorBox, form.getAttribute("data-msg-failure"));
          errorBox.hidden = false;
          return null;
        }
        var wait = Math.max(0, MIN_WAIT_MS - (Date.now() - tokenAt));
        return new Promise(function (resolve) { setTimeout(function () { resolve(tsToken); }, wait); });
      }).then(function (tsToken) {
        if (!tsToken) return null;
        var data = new URLSearchParams();
        new FormData(form).forEach(function (value, key) {
          if (typeof value !== "string") return;
          // Line breaks are rejected by the server (security spec 2.2); notes become one line.
          data.append(key, key === "notes" ? value.replace(/\s*[\r\n]+\s*/g, " ") : value);
        });
        if (tsToken) data.set("cf-turnstile-response", tsToken);
        return fetch(form.getAttribute("action"), {
          method: "POST",
          credentials: "same-origin",
          headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
          body: data.toString()
        });
      }).then(function (r) {
        if (!r) return null;
        return r.json().catch(function () { return { ok: false, error: "failed" }; }).then(function (j) {
          if (r.ok && j.ok) {
            body.hidden = true;
            successBox.hidden = false;
            successBox.focus();
          } else {
            fail(j.error === "rate" || r.status === 429 ? "rate" : "failed");
          }
        });
      }).catch(function () { fail("failed"); });
    });
  });
})();
