import { expect, test } from "@playwright/test";

import { PROJECT_ID, ROUTES, settle, volatile } from "./helpers";

// Screenshot baselines. Footage, thumbnails and relative times are masked.
for (const route of [...ROUTES, `/project/${PROJECT_ID}`]) {
  test(`baseline ${route}`, async ({ page }) => {
    await page.goto(route);
    await settle(page);
    const name = route === `/project/${PROJECT_ID}` ? "project" : route.slice(1).replace(/\//g, "-");
    await expect(page).toHaveScreenshot(`${name}.png`, { mask: volatile(page), fullPage: false });
  });
}
