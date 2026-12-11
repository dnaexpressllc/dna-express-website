// Turns the raw test outputs in .reports/ into short markdown evidence files in .reports/evidence/.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from "node:fs";

const out = ".reports/evidence";
mkdirSync(out, { recursive: true });
const stamp = new Date().toISOString().replace(/\.\d+Z$/, "Z");
const commit = process.argv[2] || "";

// Playwright
const e2e = JSON.parse(readFileSync(".reports/e2e-results.json", "utf8"));
const rows = [];
(function walk(s) {
  for (const sp of s.specs || []) for (const t of sp.tests) {
    const r = t.results[t.results.length - 1] || {};
    rows.push(`| ${sp.file.replace(/^.*e2e[\\/]/, "")} | ${sp.title.replace(/\|/g, "/")} | ${t.projectName} | ${t.status === "skipped" ? "skipped (phone-only test)" : r.status} |`);
  }
  for (const c of s.suites || []) walk(c);
})({ suites: e2e.suites });
const st = e2e.stats;
writeFileSync(`${out}/PLAYWRIGHT_E2E.md`, [
  "# Playwright e2e results", "", `Generated ${stamp} from \`.reports/e2e-results.json\`${commit ? ` (commit ${commit})` : ""}.`, "",
  "Server: PHP 8.4 built-in server on `public_html/` + local mock of Microsoft Graph / Turnstile siteverify (the mail catcher). Production CSP injected into every page; any CSP violation or JS error fails the test. Production bot minimum (3 s) on.", "",
  `**Totals:** ${st.expected} passed · ${st.unexpected} failed · ${st.flaky} flaky · ${st.skipped} skipped (phone-only tests on the desktop project).`, "",
  "| Spec | Test | Viewport | Result |", "|---|---|---|---|", ...rows, ""].join("\n"));

// axe
const axeFiles = readdirSync(".reports/axe").filter((f) => f.endsWith(".json"));
const axeRows = axeFiles.map((f) => {
  const v = JSON.parse(readFileSync(`.reports/axe/${f}`, "utf8"));
  const bad = v.filter((x) => x.impact === "serious" || x.impact === "critical");
  return `| ${f.replace(/\.json$/, "").replace(/_/g, "/")} | ${bad.length} | ${v.filter((x) => x.impact === "moderate").length} | ${v.filter((x) => x.impact === "minor").length} | ${v.map((x) => `${x.id} (${x.impact})`).join(", ") || "—"} |`;
});
writeFileSync(`${out}/AXE.md`, ["# axe accessibility results", "", `Generated ${stamp}. axe-core via @axe-core/playwright, tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice. 14 pages × 2 widths.`, "",
  "| Project / page | Serious + critical | Moderate | Minor | Rules |", "|---|---|---|---|---|", ...axeRows, ""].join("\n"));

// Lighthouse
const lh = JSON.parse(readFileSync(".reports/lighthouse/lighthouse-summary.json", "utf8"));
writeFileSync(`${out}/LIGHTHOUSE.md`, ["# Lighthouse (mobile) results", "", `Generated ${stamp}. Lighthouse 13 (mobile form factor, default simulated throttling), headless Chromium, local PHP server (no compression or cache headers; .htaccess adds both on the host).`, "",
  "| Page | Performance | Accessibility | Best practices | SEO | LCP ms | CLS | TBT ms |", "|---|---|---|---|---|---|---|---|",
  ...lh.pages.map((p) => `| ${p.page} | ${p.performance} | ${p.accessibility} | ${p["best-practices"]} | ${p.seo} | ${p.LCP_ms} | ${p.CLS} | ${p.TBT_ms} |`),
  "", `Minimum across all pages: ${Math.min(...lh.pages.flatMap((p) => [p.performance, p.accessibility, p["best-practices"], p.seo]))}. Target ≥ 95.`, ""].join("\n"));

// Fold: publish only measurements from THIS run, and only if the fold test passed in it.
let foldPassed = false;
(function walk(s) {
  for (const sp of s.specs || []) for (const t of sp.tests) {
    if (sp.title.startsWith("fold check") && t.projectName === "phone-390") foldPassed = t.status === "expected";
  }
  for (const c of s.suites || []) walk(c);
})({ suites: e2e.suites });
const foldFresh = existsSync(".reports/fold.json") && statSync(".reports/fold.json").mtimeMs >= Date.parse(e2e.stats.startTime);
if (!(foldPassed && foldFresh)) {
  rmSync(`${out}/FOLD_CHECK.md`, { force: true });
  console.log(`FOLD_CHECK not written: fold test passed=${foldPassed}, measurements from this run=${foldFresh}`);
} else {
  const f = JSON.parse(readFileSync(".reports/fold.json", "utf8"));
  writeFileSync(`${out}/FOLD_CHECK.md`, ["# Fold check (390 × 844)", "", `Generated ${stamp} by tests/e2e/site.spec.mjs ("fold check"). Fonts loaded before measuring.`, "",
    "| Page | Measured (px) | Design (spec §5) | Visible without scrolling |", "|---|---|---|---|",
    `| Home EN: bottom of 2nd chooser button | ${f["/"].lastButtonBottom} | 572 | yes (≤ 844; ≤ 660 with Safari toolbars) |`,
    `| Inicio ES: bottom of 2nd chooser button | ${f["/es/"].lastButtonBottom} | 574 | yes |`,
    `| Drive EN: bottom of Apply now | ${f["/drive/"].applyBottom} | 411 | yes |`,
    `| Operadores ES: bottom of Aplica ya | ${f["/es/operadores/"].applyBottom} | 409 | yes |`,
    "", `H1 top: EN ${f["/"].h1Top} px, ES ${f["/es/"].h1Top} px (fully visible).`, ""].join("\n"));
}
console.log(readdirSync(out).join(", "));
