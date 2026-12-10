// Playwright: EN + ES, phone 390 and desktop 1440, against PHP's built-in server + the mock mail catcher.
import { defineConfig } from "@playwright/test";

const PHP_PORT = process.env.DNA_PHP_PORT || "8788";
const CTL_PORT = process.env.DNA_CTL_PORT || "8799";
process.env.DNA_PHP_PORT = PHP_PORT;
process.env.DNA_CTL_PORT = CTL_PORT;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  workers: 1, // one shared mail catcher; keeps the per-test assertions on it simple
  reporter: [["list"], ["json", { outputFile: ".reports/e2e-results.json" }]],
  use: { baseURL: `http://127.0.0.1:${PHP_PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "phone-390", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: "desktop-1440", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: process.platform === "win32"
      ? ".venv\\Scripts\\python.exe -I tests\\handler\\harness.py serve"
      : "python -I tests/handler/harness.py serve",
    url: `http://127.0.0.1:${CTL_PORT}/messages`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: { DNA_PHP_PORT: PHP_PORT, DNA_CTL_PORT: CTL_PORT, DNA_MIN_SECONDS: "0", DNA_PER_IP: "100000",
           PHP_BIN: process.env.PHP_BIN || (process.platform === "win32" ? "C:\\dev\\_tools\\php84\\php.exe" : "php") },
  },
});
