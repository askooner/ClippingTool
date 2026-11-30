import { defineConfig } from "@playwright/test";

/**
 * Design tests (npm run test:design). Runs against the local dev server
 * with a saved login (npm run test:design:login, once). Never clicks
 * paid or destructive actions.
 */
export default defineConfig({
  testDir: "tests/design",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  snapshotPathTemplate: "{testDir}/__screenshots__/{projectName}/{arg}{ext}",
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" },
  },
  use: {
    baseURL: process.env.DESIGN_BASE_URL ?? "http://localhost:3000",
    storageState: "tests/design/.auth/state.json",
    colorScheme: "dark",
    reducedMotion: "reduce",
  },
  projects: [
    { name: "1440x900", use: { viewport: { width: 1440, height: 900 } } },
    { name: "1280x720", use: { viewport: { width: 1280, height: 720 } } },
  ],
});
