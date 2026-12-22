import { readFileSync } from "node:fs";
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

test("a medRxiv paper shows its brief and where the text came from", async ({ page }) => {
  const doi = "10.64898/2026.02.11.25340000";
  const brief = { ...JSON.parse(readFileSync("fixtures/brief/brief.json", "utf8")), key: `doi:${doi}`, arxivId: null, source: "full-text", sourceName: "medRxiv", partial: false };
  await page.route("**/api/graph/**", (r) => r.fulfill({ status: 404, json: { error: "not_found", message: "x" } }));
  await page.route("**/api/brief/**", (r) => r.fulfill({ json: brief }));
  await page.goto(`/doi/${doi}`);
  const panel = page.locator("[data-standalone-brief] [data-brief-state=ready]");
  await expect(panel).toContainText(brief.purpose);
  await expect(panel).toContainText("from the medRxiv full text");
  await expect(panel.locator("[data-brief-verdicts] li").first()).toHaveText(/Transformer \(big\) better than ConvS2S ensemble EN-DE BLEU: 28\.4 vs 26\.36/);
});
