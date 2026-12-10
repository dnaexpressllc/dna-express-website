// Copy check: rendered text of every page vs the approved copy files (independent of src/content/*.json).
// Usage: node tests/tools/copy_check.mjs <baseUrl> <COPY_EN_v2.md> <COPY_ES_v2.md> <out.md>
//
// Method (residual):
//  1. Render the page with JavaScript OFF (the content view: plain lane list, no-JS note) and all FAQ answers open.
//  2. Take its visible text, then strike out every string from the page's copy section, the site-wide section and
//     the approved non-copy list (spec section 8, artboard labels, decisions D4/D8/D9). Word boundaries are respected.
//  3. Whatever text is left over is a difference and is listed. Case-insensitive leftovers are listed as case-only.
//  4. JS-only strings (form messages, field errors) and accessible names (aria-label, alt) are checked one by one.
//  5. Every copy segment of the page that is NOT found on the page is listed as missing.
// Arrows (→ ↔ ↗) are drawn as icons, so they are ignored on both sides.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";

const [base, enPath, esPath, outPath] = process.argv.slice(2);
const PAGES = {
  en: { "/": "HOME", "/ship/": "SHIP WITH DNA", "/drive/": "DRIVE FOR DNA", "/about/": "ABOUT", "/contact/": "CONTACT", "/privacy/": "PRIVACY", "/404.html": "404" },
  es: { "/es/": "INICIO", "/es/fletes/": "FLETES", "/es/operadores/": "OPERADORES", "/es/nosotros/": "NOSOTROS", "/es/contacto/": "CONTACTO", "/es/privacidad/": "PRIVACIDAD", "/es/404.html": "404" },
};
// Labels in the copy files that describe structure and are not shown on the site.
const STRUCTURE = new Set(["Hero", "Verify-us strip", "Lanes (map teaser)", "Quick quote", "Driver band", "Intro", "Services", "Verify us",
  "Full quote form", "Headline", "Rutas (map teaser)", "Cotización rápida", "Servicios", "Mapa de rutas", "Lane map", "Verifíquenos",
  "Preguntas frecuentes (shipper FAQ)", "Preguntas frecuentes (driver FAQ)", "short form (same as Home).", "short form (same as Inicio).",
  "Phone", "Teléfono", "Header nav", "Footer"]);
// Approved wording that is not in the copy files: spec section 8 (EN approved 12/09), artboard labels (approved 12/09),
// D4 no-JS line, the D8 404/Privacy titles, the footer year from the build date (D9), and form-message reuse.
const APPROVED = {
  en: ["100 max", "80 max", "0 / 500", "Enter your company name.", "Enter your name.", "Enter an email address, like name@company.com.",
    "Enter a city and state, like El Paso, TX.", "Choose one.", "Sending…", "Menu", "Skip to content", "Week 1", "Week 2", "Week 3",
    "2 round trips", "1 round trip + home", "1 trip + home", "(opens IntelliApp in a new tab)", "to and from",
    "Something went wrong. Email sales@dnaexpressllc.com.", "Too many requests. Try again later or email us.",
    "This form needs JavaScript. You can also email your lane to sales@dnaexpressllc.com.", "Security check",
    "Regions", "Main", "Language", "EN", "ES", "404", "Email", "Office", "Drivers", "Request a quote",
    "DNA Express home", "Verify DNA Express", "Lane map: El Paso to Michigan, Indiana, Illinois, Tennessee, Laredo and Southern California",
    "DNA Express", "Thanks. Your request went to our team at sales@dnaexpressllc.com. A person will get back to you."],
  es: ["100 máx.", "80 máx.", "0 / 500", "Menú", "Semana 1", "Semana 2", "Semana 3", "2 viajes redondos", "1 viaje + casa",
    "(abre IntelliApp en una pestaña nueva)", "ida y vuelta", "Verificación de seguridad", "EN", "ES", "404",
    "Correo", "Oficina", "DNA Express, inicio", "Verifique a DNA Express", "Preguntas frecuentes", "Pedir cotización",
    "Mapa de rutas: El Paso a Michigan, Indiana, Illinois, Tennessee, Laredo y el sur de California", "DNA Express",
    "Gracias. Su solicitud ya le llegó a nuestro equipo en sales@dnaexpressllc.com. Una persona le va a contestar."],
};
// Spanish strings still in English until the native reviewer translates them (TODO-ES in src/content/es.json).
const TODO_ES = ["Enter your company name.", "Enter your name.", "Enter an email address, like name@company.com.",
  "Enter a city and state, like El Paso, TX.", "Choose one.", "Sending…", "Skip to content", "Something went wrong. Email sales@dnaexpressllc.com.",
  "Too many requests. Try again later or email us.", "This form needs JavaScript. You can also email your lane to sales@dnaexpressllc.com.",
  "Regions", "Main", "Language"];

const norm = (s) => s.replace(/[→↔↗]/g, " ").replace(/ /g, " ").replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function sections(md) {
  const out = {};
  let cur = null;
  for (const line of md.split(/\r?\n/)) {
    // Section headings are ALL CAPS page names (or Site-wide / notes); "## Mixed case" lines are copy (subheads).
    const h = line.match(/^## (.+?)(?: \(`.*`\))?(?:, in tú)?$/);
    if (h && (/^[A-ZÁÉÍÓÚÑ0-9 ]+$/.test(h[1].trim()) || /^(Site-wide|Self-check|How the key lines|Register rules|Regional word)/.test(h[1]))) {
      cur = h[1].trim(); out[cur] = []; continue;
    }
    if (cur) out[cur].push(line);
  }
  return out;
}

function segmentsOf(lines) {
  const segs = [];
  const alsoKnown = []; // forms that may appear but are not required on their own (label with colon, whole composite lines)
  const meta = {};
  for (const raw of lines) {
    let line = raw.trim();
    if (!line || line.startsWith("|") || line === "---") continue;
    const tm = line.match(/^\*\*(Title|Description):\*\* (.+)$/);
    if (tm) { meta[tm[1].toLowerCase()] = tm[2].trim(); continue; }
    if (/^(Drafted in the build step|Translated in the build step)/.test(line)) continue;
    line = line.replace(/\[CONFIRM AT LAUNCH\]/g, "").replace(/\[Reviewer:[^\]]*\]/g, "").replace(/\((HOLD)[^)]*\)/g, "")
      .replace(/→ IntelliApp/g, "").replace(/^#+\s*/, "").replace(/^\d+\.\s+/, "").replace(/^- /, "")
      .replace(/^(Fields|Button|Under the button|Confirmation|Note under [^:]+|Header nav|Footer|Phone|Teléfono):\s*/, "")
      .replace(/\((500 characters max|máximo 500 caracteres)\)/, "");
    // "**Label:** rest" is shown on the site as a separate label and text
    const parts = [];
    const bold = line.match(/^\*\*([^*]+?):\*\*\s*(.+)$/);
    const pieces = bold ? [bold[1], bold[2]] : [line];
    if (bold) alsoKnown.push(norm(bold[1] + ":"));
    for (let piece of pieces) {
      piece = piece.replace(/\*\*\[\s*([^\]]+?)\s*\]\*\*/g, "$1").replace(/\[\s*([^\]]+?)\s*\]/g, "$1").replace(/\*\*/g, "").replace(/\*/g, "");
      piece = piece.replace(/\s+,/g, ",");
      const split = piece.split(/ · | \/ |  +| → |: (?=(?:Yes|Sí|Truckload|Carga|One-time|Un solo))/);
      for (const p of split) parts.push(p);
      if (split.length > 1) alsoKnown.push(norm(piece));
    }
    for (const p of parts) {
      const s = norm(p);
      if (s && !STRUCTURE.has(s)) segs.push(s);
    }
  }
  return { segs: [...new Set(segs)], alsoKnown, meta };
}

function strike(text, strings, flags) {
  let t = ` ${text} `;
  for (const s of [...strings].sort((a, b) => b.length - a.length)) {
    if (!s) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${esc(s)}(?=$|[^\\p{L}\\p{N}])`, `gu${flags}`);
    t = t.replace(re, "$1 ¦ ");
  }
  return t;
}
const leftovers = (t) => t.split("¦").map((x) => x.replace(/^[\s,.;:·|©–—\-()]+|[\s,.;:·|–—\-()]+$/g, "").trim())
  .filter((x) => /[\p{L}]/u.test(x) && !/^\d{4} DNA Express LLC$/.test(x));

const browser = await chromium.launch();
const nojs = await (await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })).newPage();
const withjs = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const report = ["# Copy check", "",
  `Run ${new Date().toISOString()} against ${base}.`, "", `Sources: \`${enPath}\` and \`${esPath}\`.`, "",
  "Method: see the header of `tests/tools/copy_check.mjs` (residual text after striking every approved copy string; JS-only strings and accessible names checked one by one; every copy segment looked up on the page).", ""];
const totals = { missing: 0, extra: 0, caseOnly: 0, todoEs: 0 };
for (const [lang, map] of Object.entries(PAGES)) {
  const md = sections(readFileSync(lang === "en" ? enPath : esPath, "utf8"));
  const site = segmentsOf(md["Site-wide"] || []);
  // Approved copy from other pages of the same language (e.g. the short form reused on Contact).
  const all = Object.values(map).flatMap((s) => segmentsOf(md[s] || []).segs);
  for (const [path, sec] of Object.entries(map)) {
    const { segs, alsoKnown, meta } = segmentsOf(md[sec] || []);
    await nojs.goto(base + path, { waitUntil: "load" });
    const view = await nojs.evaluate(() => {
      document.querySelectorAll("details").forEach((d) => { d.open = true; });
      // Read the words as written: no CSS uppercase; show state-dependent content; drop the honeypot, the
      // visually hidden helper text (checked separately) and SVG map labels (they repeat the region names).
      const st = document.createElement("style");
      st.textContent = "*{text-transform:none!important} [hidden],.rfp-note,.lanemap__card,.form-msg{display:block!important} .hp,.vh,svg,.menu-panel,.week,.lanemap__regions,.lanemap__card{display:none!important}";
      document.head.appendChild(st);
      return { text: document.body.innerText, title: document.title, desc: document.querySelector("meta[name=description]")?.content || "" };
    });
    await withjs.goto(base + path, { waitUntil: "load" });
    const extras = await withjs.evaluate(() => {
      const out = [];
      document.querySelectorAll("[data-msg-sending]").forEach((el) => ["sending", "success", "failure", "rate"].forEach((k) => out.push(el.getAttribute("data-msg-" + k).replace(/\[\[|\]\]/g, ""))));
      document.querySelectorAll("[data-err]").forEach((el) => out.push(el.getAttribute("data-err")));
      document.querySelectorAll("[aria-label]").forEach((el) => out.push(el.getAttribute("aria-label")));
      document.querySelectorAll("img[alt]").forEach((el) => el.alt && out.push(el.alt));
      document.querySelectorAll(".vh").forEach((el) => out.push(el.textContent));
      return out;
    });
    const approved = APPROVED[lang].map(norm);
    const todo = lang === "es" ? TODO_ES.map(norm) : [];
    const known = [...segs, ...alsoKnown, ...site.segs, ...site.alsoKnown, ...all, ...approved, ...todo, "El Paso",
      ...(lang === "en" ? ["Week 1", "Week 2", "Week 3"] : [])];
    const pageText = norm(view.text);
    const residual = leftovers(strike(pageText, known, ""));
    const caseOnly = residual.filter((x) => leftovers(strike(x, known, "i")).length === 0);
    const extra = residual.filter((x) => !caseOnly.includes(x));
    // JS-only strings and accessible names, one by one
    const knownSet = new Set(known);
    const jsExtra = [...new Set(extras.map(norm))].filter((s) => s && !knownSet.has(s)
      && leftovers(strike(s, known, "")).length > 0);
    const missing = segs.filter((s) => !strike(pageText + " " + extras.map(norm).join(" "), [s], "").includes("¦")
      && !(lang === "en" && false));
    const missingCase = missing.filter((s) => strike(pageText, [s], "i").includes("¦"));
    const missingReal = missing.filter((s) => !missingCase.includes(s));
    const todoShown = lang === "es" ? todo.filter((s) => pageText.includes(s) || extras.map(norm).includes(s)) : [];
    const titleOk = meta.title ? norm(view.title) === norm(meta.title) : null;
    const descOk = meta.description ? norm(view.desc) === norm(meta.description) : null;
    totals.missing += missingReal.length; totals.extra += extra.length + jsExtra.length;
    totals.caseOnly += caseOnly.length + missingCase.length; totals.todoEs += todoShown.length;
    report.push(`## ${path} (${sec})`, "",
      `- Title: ${titleOk === null ? `not in the copy file (built: "${view.title}")` : titleOk ? "matches" : `**DIFFERS**: "${view.title}" vs "${meta.title}"`}`,
      `- Description: ${descOk === null ? `not in the copy file (built: "${view.desc}")` : descOk ? "matches" : `**DIFFERS**: "${view.desc}"`}`,
      `- Copy not found on the page (${missingReal.length})${missingReal.length ? ":" : ": none"}`, ...missingReal.map((s) => `  - "${s}"`),
      `- Case-only differences (${caseOnly.length + missingCase.length})${caseOnly.length + missingCase.length ? ":" : ": none"}`,
      ...[...missingCase.map((s) => `  - copy "${s}" shown with different capitals`), ...caseOnly.map((s) => `  - page "${s}"`)],
      `- Page text not in the copy file or the approved list (${extra.length + jsExtra.length})${extra.length + jsExtra.length ? ":" : ": none"}`,
      ...extra.map((s) => `  - "${s}"`), ...jsExtra.map((s) => `  - (JS / accessible name) "${s}"`),
      ...(lang === "es" ? [`- TODO-ES strings shown in English on this page (${todoShown.length})${todoShown.length ? ": " + todoShown.map((s) => `"${s}"`).join(", ") : ": none"}`] : []),
      "");
  }
}
report.splice(7, 0, `**Totals:** ${totals.missing} copy strings missing · ${totals.extra} texts not in copy or approved list · ${totals.caseOnly} case-only · ${totals.todoEs} TODO-ES strings shown in English (ES pages).`, "");
writeFileSync(outPath, report.join("\n") + "\n", "utf8");
console.log(JSON.stringify(totals));
await browser.close();
