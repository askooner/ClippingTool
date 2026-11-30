import { expect, test } from "@playwright/test";

import { PROJECT_ID, ROUTES, playerTop, scrollToFraction, settle } from "./helpers";

// Regressions we've already hit once. Read-only: nothing here clicks
// Analyze, Render, Send to Typefully, Delete or Disconnect.

test("project pane: player stays stuck at every scroll position, incl. 100%", async ({ page }) => {
  await page.goto(`/project/${PROJECT_ID}`);
  await settle(page);
  await page.locator(".ce-pane iframe, .ce-pane video").first().waitFor();
  await scrollToFraction(page, 0.25);
  const stuck = await playerTop(page);
  for (const f of [0.25, 0.5, 0.75, 1]) {
    await scrollToFraction(page, f);
    expect(Math.abs((await playerTop(page)) - stuck), `scroll ${f * 100}%`).toBeLessThanOrEqual(1);
  }
});

test("project page at 100%: action bar overlaps neither the pane nor the last list item", async ({ page }) => {
  await page.goto(`/project/${PROJECT_ID}`);
  await settle(page);
  await scrollToFraction(page, 1);
  const r = await page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>(".fixed.bottom-4");
    const pane = document.querySelector(".ce-pane");
    const items = document.querySelectorAll("section ul li");
    const last = items[items.length - 1];
    return {
      barTop: bar ? bar.getBoundingClientRect().top : null,
      paneBottom: pane?.getBoundingClientRect().bottom ?? 0,
      lastBottom: last?.getBoundingClientRect().bottom ?? 0,
    };
  });
  test.skip(r.barTop === null, "No clip ticked, so the action bar isn't shown.");
  expect(r.paneBottom).toBeLessThanOrEqual(r.barTop!);
  expect(r.lastBottom).toBeLessThanOrEqual(r.barTop!);
});

test("page title x is identical across routes", async ({ page }) => {
  const xs: Record<string, number> = {};
  for (const route of ROUTES) {
    await page.goto(route);
    await settle(page);
    xs[route] = Math.round((await page.locator("main h1").first().boundingBox())!.x);
  }
  const first = xs[ROUTES[0]];
  for (const route of ROUTES) expect(Math.abs(xs[route] - first), `${route}: ${JSON.stringify(xs)}`).toBeLessThanOrEqual(1);
});

test("every route root declares a valid data-register", async ({ page }) => {
  for (const route of [...ROUTES, "/feeds/sources", `/project/${PROJECT_ID}`]) {
    await page.goto(route);
    await settle(page);
    const reg = await page.locator("[data-register]").first().getAttribute("data-register");
    expect(["quiet", "working", "loud"], route).toContain(reg);
  }
});
