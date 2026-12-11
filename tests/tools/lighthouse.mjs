// Lighthouse (mobile, default throttling) on every page in both languages.
// Usage: node tests/tools/lighthouse.mjs <baseUrl> <outDir>
// Writes <outDir>/lighthouse-summary.json and one full JSON report per page; exits 1 if any score < 95.
import lighthouse from "lighthouse";
import * as chromeLauncher from "chrome-launcher";
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const [base, outDir] = process.argv.slice(2);
const PAGES = ["/", "/ship/", "/drive/", "/about/", "/contact/", "/privacy/", "/404.html",
  "/es/", "/es/fletes/", "/es/operadores/", "/es/nosotros/", "/es/contacto/", "/es/privacidad/", "/es/404.html"];
mkdirSync(outDir, { recursive: true });
const chrome = await chromeLauncher.launch({ chromePath: chromium.executablePath(), chromeFlags: ["--headless=new", "--no-sandbox"] });
const summary = [];
let failed = false;
try {
  for (const p of PAGES) {
    const result = await lighthouse(base + p, { port: chrome.port, output: "json", logLevel: "error" }, {
      extends: "lighthouse:default",
      settings: { formFactor: "mobile", onlyCategories: ["performance", "accessibility", "best-practices", "seo"] },
    });
    const lhr = result.lhr;
    const s = Object.fromEntries(Object.entries(lhr.categories).map(([k, c]) => [k, Math.round(c.score * 100)]));
    const lowAudits = Object.values(lhr.audits)
      .filter((a) => a.score !== null && a.score < 0.9 && a.scoreDisplayMode !== "informative" && a.scoreDisplayMode !== "notApplicable" && a.scoreDisplayMode !== "manual")
      .map((a) => `${a.id}: ${a.displayValue || a.score}`);
    const metrics = {
      LCP_ms: Math.round(lhr.audits["largest-contentful-paint"].numericValue),
      CLS: Number(lhr.audits["cumulative-layout-shift"].numericValue.toFixed(3)),
      TBT_ms: Math.round(lhr.audits["total-blocking-time"].numericValue),
    };
    summary.push({ page: p, ...s, ...metrics, below90: lowAudits });
    if (Object.values(s).some((v) => v < 95)) failed = true;
    writeFileSync(`${outDir}/lh${p.replace(/[\/.]+/g, "_")}.json`, result.report);
    console.log(p.padEnd(20), JSON.stringify(s), JSON.stringify(metrics), lowAudits.length ? lowAudits.join("; ") : "");
  }
} finally {
  await chrome.kill();
}
writeFileSync(`${outDir}/lighthouse-summary.json`, JSON.stringify({ base, lighthouse: "13.x", formFactor: "mobile", pages: summary }, null, 1));
process.exit(failed ? 1 : 0);
