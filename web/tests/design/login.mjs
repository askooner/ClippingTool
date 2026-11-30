// One-time: opens your Chrome at /login. Sign in yourself; the session is
// saved to tests/design/.auth/state.json (gitignored) for test:design.
import { chromium } from "@playwright/test";
import fs from "node:fs";

const base = process.env.DESIGN_BASE_URL ?? "http://localhost:3000";
const browser = await chromium.launch({ headless: false, channel: "chrome" });
const page = await (await browser.newContext()).newPage();
await page.goto(`${base}/login`);
console.log("Sign in in the browser window. Waiting for /home …");
await page.waitForURL(/\/home/, { timeout: 5 * 60_000 });
fs.mkdirSync("tests/design/.auth", { recursive: true });
await page.context().storageState({ path: "tests/design/.auth/state.json" });
console.log("Saved tests/design/.auth/state.json");
await browser.close();
