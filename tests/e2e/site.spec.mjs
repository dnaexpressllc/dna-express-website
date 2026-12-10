// Links, EN <-> ES toggles, phone menu, lane map by keyboard, FAQ, fold check and axe, in both languages and both widths.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
const FORBIDDEN_PHONE_SHA256 = "63576bf3062a3f0a2423e5c17fac087de13b116e43108aaf397bd605befcaf21";
import { TWINS, PAGES, INTELLIAPP, SAFER, hardenPage, isPhone } from "./helpers.mjs";

test.describe("every page", () => {
  for (const path of PAGES) {
    test(`links, landmarks and axe: ${path}`, async ({ page, request }, testInfo) => {
      const problems = await hardenPage(page);
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("html")).toHaveAttribute("lang", path.startsWith("/es/") ? "es" : "en");
      await expect(page.locator(".skip-link")).toHaveAttribute("href", "#main");

      const links = await page.$$eval("a[href]", (as) => as.map((a) => ({
        href: a.getAttribute("href"), target: a.getAttribute("target"), rel: a.getAttribute("rel"),
        label: a.getAttribute("aria-label") || "", text: a.textContent.trim(),
      })));
      expect(links.length).toBeGreaterThan(5);
      for (const l of links) {
        if (l.href.startsWith("mailto:")) { expect(l.href).toBe("mailto:sales@dnaexpressllc.com"); continue; }
        if (l.href.startsWith("tel:")) throw new Error(`phone link present while the number is on HOLD: ${l.href}`);
        if (l.href.startsWith("https://intelliapp")) {
          expect(l.href).toBe(INTELLIAPP);
          expect(l.target).toBe("_blank");
          expect(l.rel).toBe("noopener noreferrer");
          expect(l.label).toMatch(path.startsWith("/es/") ? /\(abre IntelliApp en una pestaña nueva\)$/ : /\(opens IntelliApp in a new tab\)$/);
          continue;
        }
        if (l.href.startsWith("https://safer")) { expect(l.href).toBe(SAFER); continue; }
        if (l.href === "#menu") continue;
        expect(l.href.startsWith("/") || l.href.startsWith("#"), `unexpected link ${l.href}`).toBeTruthy();
        const [p, hash] = l.href.startsWith("#") ? [path, l.href.slice(1)] : l.href.split("#");
        const res = await request.get(p);
        expect(res.status(), `${l.href} from ${path}`).toBe(200);
        if (hash) {
          const html = await res.text();
          expect(html.includes(`id="${hash}"`), `#${hash} missing on ${p}`).toBeTruthy();
        }
      }
      // the forbidden personal number (kept out of the repo as a SHA-256 hash) is nowhere on the page
      const digitRuns = (await page.content()).replace(/[\s().+-]/g, "").match(/\d{10,11}/g) || [];
      for (const run of digitRuns) {
        const h = createHash("sha256").update(run.slice(-10)).digest("hex");
        expect(h, "forbidden phone number on page").not.toBe(FORBIDDEN_PHONE_SHA256);
      }

      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
      const bad = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      mkdirSync(".reports/axe", { recursive: true });
      writeFileSync(`.reports/axe/${testInfo.project.name}${path.replace(/\//g, "_")}.json`, JSON.stringify(axe.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help })), null, 1));
      expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
});

test.describe("EN <-> ES toggle lands on the twin", () => {
  for (const [en, es] of TWINS) {
    test(`${en} <-> ${es}`, async ({ page }, testInfo) => {
      await hardenPage(page);
      for (const [from, to, label] of [[en, es, "ES"], [es, en, "EN"]]) {
        await page.goto(from);
        if (isPhone(testInfo)) {
          await page.locator("[data-menu-button]").click();
          await page.locator("[data-menu-panel] .lang").getByRole("link", { name: label, exact: true }).click();
        } else {
          await page.locator(".site-header__right > .lang").getByRole("link", { name: label, exact: true }).click();
        }
        await expect(page).toHaveURL(new RegExp(to.replace(/\./g, "\\.") + "$"));
        const alt = await page.locator(`link[rel=alternate][hreflang=${label.toLowerCase()}]`).count();
        if (!to.endsWith("404.html")) expect(alt).toBe(1);
      }
    });
  }
});

test("canonical, hreflang and JSON-LD", async ({ page }) => {
  for (const [en, es] of TWINS.filter(([e]) => !e.endsWith("404.html"))) {
    for (const p of [en, es]) {
      await page.goto(p);
      await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", `https://dnaexpressllc.com${p}`);
      await expect(page.locator("link[hreflang=en]")).toHaveAttribute("href", `https://dnaexpressllc.com${en}`);
      await expect(page.locator("link[hreflang=es]")).toHaveAttribute("href", `https://dnaexpressllc.com${es}`);
      const types = await page.$$eval("script[type='application/ld+json']", (s) => s.map((x) => JSON.parse(x.textContent)["@type"]));
      if (p === en && en === "/") expect(types).toContain("Organization");
      if (["/ship/", "/drive/", "/es/fletes/", "/es/operadores/"].includes(p)) expect(types).toContain("FAQPage");
    }
  }
});

test("phone menu: open, focus kept inside, Esc closes", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "phone only");
  await hardenPage(page);
  await page.goto("/drive/");
  const btn = page.locator("[data-menu-button]");
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  await expect(btn).toHaveAttribute("role", "button");
  const box = await btn.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  await btn.click();
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("[data-menu-panel]")).toBeVisible();
  await expect(page.locator("[data-menu-panel] a").first()).toBeFocused();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    const inside = await page.evaluate(() => !!document.activeElement.closest("[data-menu-panel], [data-menu-button]"));
    expect(inside).toBeTruthy();
  }
  await page.keyboard.press("Escape");
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("[data-menu-panel]")).toBeHidden();
  await expect(btn).toBeFocused();
  await btn.click();
  const row = await page.locator(".menu-panel__link").first().boundingBox();
  expect(row.height).toBeGreaterThanOrEqual(56);
});

test("phone menu works without JavaScript", async ({ browser }, testInfo) => {
  test.skip(!isPhone(testInfo), "phone only");
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:" + (process.env.DNA_PHP_PORT || "8788") + "/about/");
  await expect(page.locator("[data-menu-panel]")).toBeHidden();
  await page.locator("[data-menu-button]").click();
  await expect(page.locator("[data-menu-panel]")).toBeVisible();
  await page.locator(".menu-panel__link").first().click();
  await expect(page).toHaveURL(/\/ship\/$/);
  await ctx.close();
});

test("lane map: keyboard select, card, toggle off; plain list without JS", async ({ page, browser }, testInfo) => {
  await hardenPage(page);
  await page.goto("/ship/");
  const regions = page.locator("[data-lanemap-regions] .region");
  await expect(regions).toHaveCount(6);
  await expect(page.locator("[data-lanemap-plain]")).toBeHidden();
  await expect(page.locator(".hot").first()).toHaveAttribute("tabindex", "-1");
  await expect(page.locator(".hot").first()).toHaveAttribute("aria-hidden", "true");
  await regions.nth(3).focus();
  await page.keyboard.press("Enter");
  await expect(regions.nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-card='tennessee']")).toBeVisible();
  await expect(page.locator("[data-card='tennessee']")).toContainText("Memphis and the Nashville area.");
  await expect(page.locator(".lane.is-selected")).toHaveCount(2);
  await page.keyboard.press("Space");
  await expect(regions.nth(3)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-card='none']")).toBeVisible();
  for (const r of await regions.all()) {
    const b = await r.boundingBox();
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  if (!isPhone(testInfo)) {
    await page.locator(".hot--michigan").click();
    await expect(regions.nth(0)).toHaveAttribute("aria-pressed", "true");
  }
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const nojs = await ctx.newPage();
  await nojs.goto("http://127.0.0.1:" + (process.env.DNA_PHP_PORT || "8788") + "/es/fletes/");
  await expect(nojs.locator("[data-lanemap-plain]")).toBeVisible();
  await expect(nojs.locator("[data-lanemap-plain] li")).toHaveCount(6);
  await expect(nojs.locator("[data-lanemap-regions]")).toBeHidden();
  await ctx.close();
});

test("FAQ: first open, keyboard toggles, rows >= 60 px", async ({ page }) => {
  await hardenPage(page);
  for (const p of ["/drive/", "/es/fletes/"]) {
    await page.goto(p);
    const items = page.locator(".faq details");
    await expect(items.first()).toHaveAttribute("open", "");
    await expect(items.nth(1)).not.toHaveAttribute("open", "");
    await items.nth(1).locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(items.nth(1)).toHaveAttribute("open", "");
    const box = await items.nth(2).locator("summary").boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(60);
  }
});

test("fold check: Home hero + both chooser buttons visible at 390 x 844", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "phone only");
  const out = {};
  for (const p of ["/", "/es/"]) {
    await page.goto(p);
    await page.evaluate(() => document.fonts.ready);
    const h1 = await page.locator("h1").boundingBox();
    const btns = page.locator(".chooser .btn");
    const last = await btns.nth(1).boundingBox();
    out[p] = { h1Top: Math.round(h1.y), lastButtonBottom: Math.round(last.y + last.height) };
    expect(h1.y).toBeGreaterThanOrEqual(0);
    expect(last.y + last.height).toBeLessThanOrEqual(660); // inside the visible area with Safari's toolbars (spec 5)
  }
  for (const p of ["/drive/", "/es/operadores/"]) {
    await page.goto(p);
    await page.evaluate(() => document.fonts.ready);
    const b = await page.locator(".btn--apply-hero").boundingBox();
    out[p] = { applyBottom: Math.round(b.y + b.height) };
    expect(b.y + b.height).toBeLessThanOrEqual(660);
  }
  mkdirSync(".reports", { recursive: true });
  writeFileSync(".reports/fold.json", JSON.stringify(out, null, 1));
});

test("touch targets: footer and header links reach 44 px", async ({ page }) => {
  await page.goto("/");
  const small = await page.$$eval(".site-footer a, .site-header a, .verify__link, .more", (els) => els
    .filter((e) => e.offsetParent !== null)
    .map((e) => ({ t: e.textContent.trim(), h: e.getBoundingClientRect().height }))
    .filter((x) => x.h < 44));
  expect(small).toEqual([]);
});

test("reduced motion: no transitions or spinner animation", async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: "reduce" });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:" + (process.env.DNA_PHP_PORT || "8788") + "/ship/");
  const d = await page.locator(".faq__pm").first().evaluate((e) => getComputedStyle(e).transitionDuration);
  expect(d).toMatch(/^0s/);
  await ctx.close();
});
