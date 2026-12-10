// Dev helper: full-page screenshots of pages at phone (390) and desktop (1440) widths.
// Usage: node tests/tools/shoot.mjs <baseUrl> <outDir> <path> [<path> ...]   (env WIDTHS=390,1440  FULL=1)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base, outDir, ...paths] = process.argv.slice(2);
const widths = (process.env.WIDTHS || "390,1440").split(",").map(Number);
const full = process.env.FULL !== "0";
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const p of paths) {
    await page.goto(base + p, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.fonts.ready);
    const name = (p.replace(/[\/#?]+/g, "_").replace(/^_|_$/g, "") || "home") + `-${width}.png`;
    await page.screenshot({ path: `${outDir}/${name}`, fullPage: full });
    console.log(name);
  }
  await ctx.close();
}
await browser.close();
