import type { Locator, Page } from "@playwright/test";

export const PROJECT_ID = process.env.TEST_PROJECT_ID ?? "6dcd1eca-7277-4351-8bc0-88bc58f875e6";

export const ROUTES = ["/home", "/library", "/clips", "/feeds", "/settings"] as const;

/** Things that change between runs: footage, thumbnails, relative times. */
export function volatile(page: Page): Locator[] {
  return [
    page.locator("iframe"),
    page.locator("video"),
    page.locator("img"),
    page.getByText(/\b\d+\s?(s|m|h|d|min|mins|hours?|days?)\s+ago\b/i),
    page.getByText(/^Running /),
    page.locator("[data-volatile]"),
  ];
}

export async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.evaluate(() => document.fonts.ready);
}

/** Player's top edge (iframe or video inside the review pane). */
export async function playerTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    const pane = document.querySelector(".ce-pane");
    const el = pane?.querySelector("iframe,video") ?? pane;
    return el ? Math.round(el.getBoundingClientRect().top) : NaN;
  });
}

export async function scrollToFraction(page: Page, f: number) {
  await page.evaluate((frac) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    window.scrollTo(0, Math.round(max * frac));
  }, f);
  await page.waitForTimeout(250);
}
