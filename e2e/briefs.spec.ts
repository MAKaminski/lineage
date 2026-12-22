import { expect, test, type Page } from "@playwright/test";

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

test("/briefs renders (empty store in CI) — 0 console errors", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/briefs");
  await expect(page.getByRole("heading", { name: "Briefs", level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("home live strip lists the latest briefs as links", async ({ page }) => {
  const errors = watchErrors(page);
  const iso = new Date(Date.now() - 3 * 60_000).toISOString();
  await page.route("**/api/briefs?limit=5", (r) => r.fulfill({ json: { total: 2, briefs: [
    { key: "2612.30145", title: "NuFormer 2.0: The next generation of finance foundation models", purpose: "p", generatedAt: iso, partial: false },
    { key: "2612.13142", title: "HAT-GPT-S", purpose: "p", generatedAt: iso, partial: false },
  ] } }));
  await page.goto("/");
  const strip = page.locator("[data-live-briefs]");
  await expect(strip.getByRole("link", { name: /NuFormer 2\.0/ })).toHaveAttribute("href", "/abs/2612.30145?tab=brief");
  await expect(strip).toContainText("3 min ago");
  expect(errors).toEqual([]);
});

test("tour plays the self-hosted mp4 with captions, no YouTube request", async ({ page }) => {
  const errors = watchErrors(page);
  const thirdParty: string[] = [];
  page.on("request", (r) => { if (/youtube/.test(r.url())) thirdParty.push(r.url()); });
  await page.route("**/video/lineage-explainer.mp4", (r) => r.fulfill({ status: 204, body: "" }));
  await page.goto("/");
  await page.getByRole("button", { name: "Play the 46-second tour" }).click();
  const video = page.locator("#tour video, video").first();
  await expect(video).toHaveAttribute("src", "/video/lineage-explainer.mp4");
  await expect(video.locator("track[kind=captions]")).toHaveAttribute("src", "/video/lineage-explainer.vtt");
  expect(thirdParty).toEqual([]);
  expect(errors.filter((e) => !/media|video|NotSupported|play\(\)/i.test(e))).toEqual([]);
});
