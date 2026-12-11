import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";

export const TWINS = [
  ["/", "/es/"],
  ["/ship/", "/es/fletes/"],
  ["/drive/", "/es/operadores/"],
  ["/about/", "/es/nosotros/"],
  ["/contact/", "/es/contacto/"],
  ["/privacy/", "/es/privacidad/"],
  ["/404.html", "/es/404.html"],
];
export const PAGES = TWINS.flat();
export const INTELLIAPP = "https://intelliapp.driverapponline.com/c/4135577?uri_b=ia_4135577_1501846678";
export const SAFER = "https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=7558013";
export const CTL = `http://127.0.0.1:${process.env.DNA_CTL_PORT || "8799"}`;

// The production CSP from .htaccess (minus upgrade-insecure-requests, which would break plain-http localhost).
const htaccess = readFileSync(new URL("../../src/root/.htaccess", import.meta.url), "utf8");
export const CSP = htaccess.match(/Content-Security-Policy "([^"]+)"/)[1].replace(/;\s*upgrade-insecure-requests/, "");

/** Serve every same-origin document with the production CSP and fail the test on any CSP violation or JS error. */
export async function hardenPage(page) {
  const problems = [];
  await page.route("**/*", async (route) => {
    const req = route.request();
    if (req.resourceType() !== "document" || !req.url().startsWith("http://127.0.0.1")) return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), "content-security-policy": CSP } });
  });
  page.on("console", (msg) => {
    const text = msg.text();
    if (msg.type() === "error" && !/favicon|Failed to load resource: the server responded with a status of 4(04|00|29)|status of 502/.test(text)) problems.push(text);
    if (/Content Security Policy/i.test(text)) problems.push(text);
  });
  page.on("pageerror", (err) => problems.push(String(err)));
  return problems;
}

export async function ctl(query) {
  const r = await fetch(`${CTL}/set?${query}`);
  expect(r.ok).toBeTruthy();
}
export async function messages() {
  return (await fetch(`${CTL}/messages`)).json();
}
export const isPhone = (testInfo) => testInfo.project.name.startsWith("phone");
