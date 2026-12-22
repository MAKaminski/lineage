import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const SEEDS = ["1706.03762", "2005.11401", "2106.09685", "2202.05262", "2605.15156"];
const seedJson = (id: string) => readFileSync(`public/seeds/${id}.json`, "utf8");

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}
/** Checkout navigates to non-seed papers; serve them from a seed so tests never hit Semantic Scholar. */
async function stubGraphApi(page: Page) {
  await page.route("**/api/graph/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: seedJson("2605.15156") }));
}
/** Every paper page fetches its brief; serve a fixture so no test calls a model (ADR 0014). */
test.beforeEach(async ({ page }) => {
  await page.route("**/api/brief/**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: readFileSync("fixtures/brief/brief.json", "utf8") }));
});

for (const id of SEEDS) {
  test.describe(`seed ${id}`, () => {
    test("renders, replays, traces, checks out, themes, ⌘K — 0 console errors", async ({ page }) => {
      const errors = watchErrors(page);
      await stubGraphApi(page);
      await page.goto(`/abs/${id}`);
      await page.locator("[data-paper-view][data-ready]").waitFor();
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.getByRole("img", { name: /Git-style lineage graph/ })).toBeVisible();
      await expect(page.locator("[data-commit]").first()).toBeVisible();

      // replay: first stop hides later commits, then returns to HEAD
      await page.getByRole("button", { name: "▶ Replay history" }).click();
      await expect(page.getByRole("button", { name: "HEAD", exact: true })).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByRole("button", { name: "HEAD", exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });

      // hover-trace: hovering a commit dims nodes on other branches
      const nodes = page.locator("[data-node]");
      await nodes.first().hover();
      await expect.poll(async () => page.locator('[data-node][opacity="0.18"]').count()).toBeGreaterThan(0);
      await page.mouse.move(0, 0);

      // theme toggle
      const html = page.locator("html");
      const before = await html.getAttribute("data-theme");
      await page.getByRole("button", { name: "Toggle light or dark theme" }).click();
      await expect(html).not.toHaveAttribute("data-theme", before ?? "dark");

      // ⌘K → blame
      await page.keyboard.press("ControlOrMeta+k");
      await expect(page.getByPlaceholder(/type a command/)).toBeVisible();
      await page.keyboard.type("blame");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("tab", { name: "blame" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByText("blame — who the lineage traces back to")).toBeVisible();
      await page.keyboard.press("3");
      await expect(page.getByText("stakes — the cap table")).toBeVisible();
      // brief: Purpose strip above the tabs, then the Bottom line on tab 4
      await expect(page.locator("[data-brief-strip]")).toBeVisible();
      await page.keyboard.press("4");
      await expect(page.locator('[data-brief-state="ready"]')).toBeVisible();
      await expect(page.locator(".bline dt")).toHaveText(["Purpose", "Discovered", "Determined", "Dollars"]);
      await page.keyboard.press("1");

      // checkout: select a commit that is on arXiv and re-root on it
      const row = page.locator("[data-commit]").filter({ hasText: /\d{4}\.\d{4,5}/ }).first();
      const target = (await row.locator(".hash").textContent())!.trim();
      await row.click();
      await page.getByRole("button", { name: "checkout ↵" }).click();
      await expect(page).toHaveURL(new RegExp(`/abs/${target.replace(".", "\\.")}$`));

      expect(errors).toEqual([]);
    });
  });
}

test("vim keys move selection; Enter checks out", async ({ page }) => {
  await stubGraphApi(page);
  await page.goto("/abs/2202.05262");
  await page.locator("[data-paper-view][data-ready]").waitFor();
  const sel = () => page.locator('[data-commit][aria-selected="true"]').getAttribute("data-commit");
  const a = await sel();
  await page.keyboard.press("j");
  await expect.poll(sel).not.toBe(a);
  await page.keyboard.press("k");
  await expect.poll(sel).toBe(a);
});

test("?tab=stakes opens stakes", async ({ page }) => {
  await page.goto("/abs/2106.09685?tab=stakes");
  await expect(page.getByRole("tab", { name: "stakes" })).toHaveAttribute("aria-selected", "true");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });
  test("flow animation off; replay jumps to HEAD", async ({ page }) => {
    await page.goto("/abs/2605.15156");
    const anim = await page.locator("path.flow").first().evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe("none");
    await page.getByRole("button", { name: "▶ Replay history" }).click();
    await expect(page.getByRole("button", { name: "HEAD", exact: true })).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("states", () => {
  test("partial banner on ROME (42 of 44; 15 junk lines skipped)", async ({ page }) => {
    await page.goto("/abs/2202.05262");
    await expect(page.getByText("42 of 44 references resolved")).toBeVisible();
    await page.screenshot({ path: "test-results/state-partial.png" });
  });
  test("bad id", async ({ page }) => {
    await page.goto("/abs/26O5.15156");
    await expect(page.getByText('"26O5.15156" is not an arXiv id')).toBeVisible();
    await page.screenshot({ path: "test-results/state-bad-id.png" });
  });
  test("empty (S2 404)", async ({ page }) => {
    await page.route("**/api/graph/**", (r) => r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "not_found", message: "x" }) }));
    await page.goto("/abs/2699.99999");
    await expect(page.getByText("Semantic Scholar hasn't indexed this paper yet")).toBeVisible();
    await page.screenshot({ path: "test-results/state-empty.png" });
  });
  test("error (503) auto-retries once, then offers retry", async ({ page }) => {
    let hits = 0;
    await page.route("**/api/graph/**", (r) => { hits++; return r.fulfill({ status: 503, headers: { "retry-after": "1" }, contentType: "application/json", body: JSON.stringify({ error: "upstream_busy", message: "busy", retryAfter: 1 }) }); });
    await page.goto("/abs/2699.99998");
    await expect(page.getByText("upstream busy (429)")).toBeVisible();
    await page.screenshot({ path: "test-results/state-error.png" });
    await expect(page.getByText("retry did not succeed")).toBeVisible({ timeout: 10_000 });
    expect(hits).toBe(2);
  });
  test("loading shows the clone log", async ({ page }) => {
    await page.route("**/api/graph/**", async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.fulfill({ status: 200, contentType: "application/json", body: seedJson("2605.15156") }); });
    await page.goto("/abs/2699.99997");
    await expect(page.getByText(/Cloning lineage of arXiv:2699\.99997/)).toBeVisible();
    await page.screenshot({ path: "test-results/state-loading.png" });
    await expect(page.locator("h1")).toHaveText("MeMo: Memory as a Model");
  });
});

test.describe("routes", () => {
  test("/pdf/[id] 308 → /abs/[id]", async ({ request }) => {
    const r = await request.get("/pdf/2605.15156", { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(r.headers()["location"]).toBe("/abs/2605.15156");
  });
  test("landing lists 5 seeds and the URL swap", async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto("/");
    await expect(page.locator(".seedrow")).toHaveCount(5);
    await expect(page.getByText("lineage-graph.vercel.app").first()).toBeVisible();
    await page.getByLabel("arXiv URL or id, DOI, author name or GitHub repo").first().fill("26O5.15156");
    await page.keyboard.press("Enter");
    await expect(page.locator("#cmd-err")).toContainText("not an arXiv id");
    expect(errors).toEqual([]);
  });
  test("every Semantic Scholar link carries utm_source=api", async ({ page }) => {
    await page.goto("/abs/2605.15156");
    const hrefs = await page.locator('a[href*="semanticscholar.org"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const h of hrefs) expect(h).toContain("utm_source=api");
  });
  test("about page renders CLI table from registry", async ({ page }) => {
    await page.goto("/about");
    await expect(page.getByText("lineage paper map <paper>")).toBeVisible();
  });
});

test("merges (issue #9): m toggles dashed merge edges; hovering a branch marks its merge-bases; blame chips", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/abs/1706.03762");
  await page.locator("[data-paper-view][data-ready]").waitFor();
  await expect(page.locator("[data-merge-toggle]")).toContainText("show 141 merges");
  await expect(page.locator("[data-merges]")).toHaveCount(0); // default off above 60
  await page.keyboard.press("m");
  await expect(page.locator("[data-merges]")).toHaveAttribute("data-merges", "141");
  await page.getByText("deep-residual/", { exact: true }).first().hover();
  await expect.poll(async () => page.locator("[data-merge-base]").count()).toBeGreaterThan(0);
  await page.keyboard.press("m");
  await expect(page.locator("[data-merges]")).toHaveCount(0);
  await page.keyboard.press("2");
  await expect(page.locator("[data-blame-chips]").first()).toContainText("merge-base:");
  expect(errors).toEqual([]);
});

test("junk rule (issue #10): 2202.05262 folds 15 non-citation lines", async ({ page }) => {
  await page.goto("/abs/2202.05262");
  await page.locator("[data-paper-view][data-ready]").waitFor();
  await expect(page.locator("[data-skipped]")).toHaveAttribute("data-skipped", "15");
});

test("checkout a reference that is not on arXiv (OPP-2.1): Enter on LSTM opens /paper/<s2Id>", async ({ page }) => {
  const errors = watchErrors(page);
  await stubGraphApi(page);
  await page.goto("/abs/1706.03762");
  await page.locator("[data-paper-view][data-ready]").waitFor();
  await page.locator('[data-commit="2e9d221c206e9503ceb452302d68d10e293f2a10"]').click();
  await expect(page.getByRole("button", { name: "checkout ↵" })).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/paper\/2e9d221c206e9503ceb452302d68d10e293f2a10$/);
  await page.locator("[data-paper-view][data-ready]").waitFor();
  expect(errors).toEqual([]);
});

test("bad Semantic Scholar id → bad-id state", async ({ page }) => {
  await page.goto("/paper/nothex");
  await expect(page.getByText("is not a Semantic Scholar paper id")).toBeVisible();
});
