// Every quote-form state from the states artboard, with JavaScript and without, against the local mail catcher.
import { test, expect } from "@playwright/test";
import { hardenPage, ctl, messages, isPhone } from "./helpers.mjs";

const PASS_KEY = "1x00000000000000000000AA";   // Cloudflare test key: always passes, invisible
const VISIBLE_KEY = "3x00000000000000000000FF"; // Cloudflare test key: forces the interactive (visible) widget

test.beforeEach(async () => { await ctl("reset=1"); await ctl(`sitekey=${PASS_KEY}`); });

async function fillShort(page, pfx, over = {}) {
  const v = { company: "Acme Manufacturing", name: "Maria Lopez", email: "maria@acme.example", pickup: "El Paso, TX", delivery: "Detroit, MI", phone: "915 555 0100", ...over };
  for (const [k, val] of Object.entries(v)) await page.fill(`#${pfx}-${k}`, val);
}

test("short form: empty -> field errors -> focus first error -> fix -> sending -> success (EN)", async ({ page }) => {
  const problems = await hardenPage(page);
  await page.goto("/");
  const form = page.locator("#q-form");
  await form.scrollIntoViewIfNeeded();
  // empty state: 1.5 px input border in CSS (Chrome snaps it to whole device pixels), colour #8C8781
  await expect(page.locator("#q-company")).toHaveCSS("border-top-color", "rgb(140, 135, 129)");

  // focused state: 3 px ring
  await page.locator("#q-company").focus();
  await expect(page.locator("#q-company")).toHaveCSS("outline-width", "3px");

  // field errors
  await form.locator("[data-submit]").click();
  await expect(page.locator("#q-company")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#q-company")).toBeFocused();
  await expect(page.locator("#q-company-err")).toHaveText("Enter your company name.");
  await expect(page.locator("#q-company")).toHaveAttribute("aria-describedby", "q-company-err");
  await expect(page.locator("#q-email-err")).toHaveText("Enter an email address, like name@company.com.");
  await expect(page.locator("#q-pickup-err")).toHaveText("Enter a city and state, like El Paso, TX.");
  await expect(page.locator("#q-phone")).not.toHaveAttribute("aria-invalid", "true");
  await page.fill("#q-email", "maria@acme");
  await form.locator("[data-submit]").click();
  await expect(page.locator("#q-email-err")).toBeVisible();

  // submitting: hold the response so the state can be seen
  await fillShort(page, "q");
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route("**/api/quote.php", async (route) => { await held; await route.continue(); });
  await form.locator("[data-submit]").click();
  const btn = form.locator("[data-submit]");
  await expect(btn).toHaveAttribute("aria-busy", "true");
  await expect(btn).toBeDisabled();
  await expect(btn).toContainText("Sending…");
  await expect(btn).toHaveCSS("background-color", "rgb(138, 42, 47)");
  release();

  // success replaces the form and takes focus
  const ok = form.locator("[data-form-success]");
  await expect(ok).toBeVisible();
  await expect(ok).toHaveAttribute("role", "status");
  await expect(ok).toContainText("Thanks. Your request went to our team at sales@dnaexpressllc.com. A person will get back to you.");
  await expect(ok).toBeFocused();
  await expect(form.locator("[data-form-body]")).toBeHidden();
  const msgs = await messages();
  expect(msgs).toHaveLength(1);
  expect(msgs[0].message.toRecipients[0].emailAddress.address).toBe("sales@dnaexpressllc.com");
  expect(msgs[0].message.replyTo[0].emailAddress.address).toBe("maria@acme.example");
  expect(msgs[0].message.body.contentType).toBe("Text");
  expect(msgs[0].message.subject).toBe("Website quote request (EN)");
  expect(problems).toEqual([]);
});

test("full form (Ship): chips, RFP note, counter, success", async ({ page }) => {
  const problems = await hardenPage(page);
  await page.goto("/ship/");
  const form = page.locator("#s-form");
  await form.scrollIntoViewIfNeeded();
  await expect(form.locator("input[type=file]")).toHaveCount(0);

  await form.locator("[data-submit]").click();
  await expect(page.locator("#s-company")).toBeFocused();
  await expect(page.locator("#s-service-err")).toHaveText("Choose one.");
  await expect(page.locator("#s-often-err")).toHaveText("Choose one.");

  await fillShort(page, "s");
  await form.getByLabel("Truckload").check();
  await expect(page.locator(".rfp-note")).toBeHidden();
  await form.getByLabel("I have an RFP").check();
  await expect(page.locator(".rfp-note")).toBeVisible();
  await expect(page.locator(".rfp-note")).toHaveText("Email your RFP file to sales@dnaexpressllc.com. We don't accept file uploads on this site.");
  await expect(page.locator("#s-often-err")).toBeHidden();
  await form.locator("#s-team-group").getByLabel("Yes").check();
  await form.locator("#s-appt-group").getByLabel("No").check();
  for (const chip of await form.locator(".chip").all()) {
    expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }

  // counter: "n / 500", bold from 450, field stops at 500
  await page.fill("#s-notes", "x".repeat(460));
  await expect(page.locator("#s-notes-count")).toHaveText("460 / 500");
  await expect(page.locator("#s-notes-count")).toHaveCSS("font-weight", "700");
  await page.fill("#s-notes", "Dock hours 7 to 3.\nTwo pallets of returns go back with the trailer.");
  await expect(page.locator("#s-notes-count")).toHaveText(/^\d+ \/ 500$/);
  expect(await page.locator("#s-notes").getAttribute("maxlength")).toBe("500");

  await form.locator("[data-submit]").click();
  await expect(form.locator("[data-form-success]")).toBeVisible();
  const body = (await messages())[0].message.body.content;
  expect(body).toContain("How often: rfp");
  expect(body).toContain("Notes: Dock hours 7 to 3. Two pallets of returns go back with the trailer.");
  expect(problems).toEqual([]);
});

test("Spanish success message", async ({ page }) => {
  await hardenPage(page);
  await page.goto("/es/contacto/");
  await fillShort(page, "c");
  await page.locator("#c-form [data-submit]").click();
  await expect(page.locator("#c-form [data-form-success]")).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#c-form [data-form-success]")).toContainText("Gracias. Su solicitud ya le llegó a nuestro equipo");
  await expect.poll(async () => (await messages()).length).toBe(1);
  expect((await messages())[0].message.subject).toBe("Website quote request (ES)");
});

test("generic failure keeps the answers and links the email", async ({ page }) => {
  await hardenPage(page);
  await ctl("graph=500");
  await page.goto("/contact/");
  await fillShort(page, "c");
  await page.locator("#c-form [data-submit]").click();
  const err = page.locator("#c-form [data-form-error]");
  await expect(err).toBeVisible();
  await expect(err).toHaveAttribute("role", "alert");
  await expect(err).toHaveText("Something went wrong. Email sales@dnaexpressllc.com.");
  await expect(err.locator("a")).toHaveAttribute("href", "mailto:sales@dnaexpressllc.com");
  await expect(page.locator("#c-company")).toHaveValue("Acme Manufacturing");
  await expect(page.locator("#c-form [data-submit]")).toBeEnabled();
  // a retry after the fault clears works (a fresh single-use token was fetched)
  await ctl("graph=202");
  await page.locator("#c-form [data-submit]").click();
  await expect(page.locator("#c-form [data-form-success]")).toBeVisible();
});

test("rate-limited message", async ({ page }) => {
  await hardenPage(page);
  await page.goto("/");
  await page.route("**/api/quote.php", (route) => route.fulfill({ status: 429, contentType: "application/json", body: '{"ok":false,"error":"rate"}' }));
  await fillShort(page, "q");
  await page.locator("#q-form [data-submit]").click();
  const err = page.locator("#q-form [data-form-error]");
  await expect(err).toHaveText("Too many requests. Try again later or email us.");
  await expect(err.locator("a")).toHaveText("email us");
});

test("Turnstile: slot above the button; visible fallback renders there", async ({ page }) => {
  await ctl(`sitekey=${VISIBLE_KEY}`);
  await hardenPage(page);
  await page.goto("/contact/");
  const slot = page.locator("#c-form [data-turnstile]");
  const btn = page.locator("#c-form [data-submit]");
  await page.locator("#c-company").focus();
  // Cloudflare draws the widget inside a closed shadow root, so check its frame and the box it fills.
  await expect.poll(() => page.frames().some((f) => f.url().startsWith("https://challenges.cloudflare.com/")), { timeout: 20000 }).toBe(true);
  await expect.poll(async () => (await slot.boundingBox()).height, { timeout: 20000 }).toBeGreaterThanOrEqual(65);
  const s = await slot.boundingBox();
  const b = await btn.boundingBox();
  expect(s.y + s.height).toBeLessThanOrEqual(b.y);
  expect(s.width).toBeLessThanOrEqual(302);
});

test("fast submit (under the 3 s bot minimum) still really sends, never a false success", async ({ page }) => {
  await hardenPage(page);
  await page.goto("/contact/");            // the form is on screen, so the token is issued at load
  await fillShort(page, "c");               // and submitted well inside 3 seconds
  await page.locator("#c-form [data-submit]").click();
  await expect(page.locator("#c-form [data-form-success]")).toBeVisible({ timeout: 30000 });
  await expect.poll(async () => (await messages()).length).toBe(1);
});

test("no bot-check token: nothing is posted, answers and form token are kept", async ({ page }) => {
  await hardenPage(page);
  await page.route("https://challenges.cloudflare.com/**", (route) => route.abort());
  let posted = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/quote.php")) posted += 1; });
  await page.goto("/contact/");
  await fillShort(page, "c");
  await page.locator("#c-form [data-submit]").click();
  const err = page.locator("#c-form [data-form-error]");
  await expect(err).toBeVisible({ timeout: 30000 });
  await expect(err).toHaveText("Something went wrong. Email sales@dnaexpressllc.com.");
  expect(posted).toBe(0);
  await expect(page.locator("#c-company")).toHaveValue("Acme Manufacturing");
  await expect(page.locator("#c-form [data-submit]")).toBeEnabled();
});

test("invalid optional phone is flagged and focused, nothing is posted", async ({ page }) => {
  await hardenPage(page);
  let posted = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api/quote.php")) posted += 1; });
  await page.goto("/ship/");
  await fillShort(page, "s", { phone: "555-0100 ext 4" });
  await page.locator("#s-form").getByLabel("Truckload").check();
  await page.locator("#s-form").getByLabel("Weekly").check();
  await page.locator("#s-team-group").getByLabel("Yes").check();
  await page.locator("#s-appt-group").getByLabel("No").check();
  await page.locator("#s-form [data-submit]").click();
  await expect(page.locator("#s-phone")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#s-phone")).toBeFocused();
  expect(posted).toBe(0);
});

test("no JavaScript: noscript note, native validation, plain failure page", async ({ browser }, testInfo) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: isPhone(testInfo) ? { width: 390, height: 844 } : { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const base = "http://127.0.0.1:" + (process.env.DNA_PHP_PORT || "8788");
  await page.goto(base + "/contact/");
  await expect(page.locator("#c-form .noscript-note")).toHaveText("This form needs JavaScript. You can also email your lane to sales@dnaexpressllc.com.");
  // field error state without JS = the browser's own required/email checks
  await page.locator("#c-form [data-submit]").click();
  await expect(page).toHaveURL(/\/contact\/$/);
  expect(await page.locator("#c-company").evaluate((e) => e.validity.valueMissing)).toBe(true);
  await fillShort(page, "c");
  await page.locator("#c-form [data-submit]").click();
  // without JS there is no bot-check token, so the handler answers with the plain failure page (decision D4)
  await expect(page.locator("body")).toContainText("Something went wrong. Email sales@dnaexpressllc.com.");
  await expect(page.locator("a[href='mailto:sales@dnaexpressllc.com']")).toBeVisible();
  expect(await messages()).toHaveLength(0);
  await ctx.close();
});
