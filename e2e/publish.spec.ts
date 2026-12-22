import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("publish guide: steps, saved ticks, metadata check, cutoff, open lineage — 0 console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/api/graph/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await page.route("**/api/brief/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: readFileSync("fixtures/brief/brief.json", "utf8") })); // no model access in CI: the real route answers 503

  await page.goto("/publish");
  await expect(page.locator("h1")).toHaveText("Post your paper");
  await expect(page.getByRole("checkbox")).toHaveCount(11);

  // venue chooser
  await page.getByRole("button", { name: "Zenodo" }).click();
  await expect(page.getByText("Mints a DOI")).toBeVisible();

  // a tick survives reload (localStorage)
  await page.getByLabel("Mark step 1 done").check();
  await expect(page.getByText("1/11")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Mark step 1 done")).toBeChecked();

  // metadata checker
  await page.getByLabel("Title to check").fill("ATTENTION IS ALL YOU NEED");
  await expect(page.getByText("No all-caps titles")).toBeVisible();

  // cutoff countdown renders
  await expect(page.getByText("NEXT CUTOFF · 14:00 ET")).toBeVisible();

  // open your paper's lineage
  await page.getByLabel("Your paper").fill("arxiv.org/abs/1706.03762");
  await page.getByRole("button", { name: "See its lineage" }).click();
  await expect(page).toHaveURL(/\/abs\/1706\.03762$/);
  await expect(page.locator("[data-brief-strip]")).toBeVisible(); // the paper page has settled, brief included

  expect(errors).toEqual([]);
});

test("publish guide fits a 390 px phone with no horizontal scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/publish");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
