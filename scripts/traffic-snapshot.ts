/**
 * IN.traffic.snapshot — save GitHub traffic + stargazers before GitHub's 14-day window drops them.
 *   GH_TRAFFIC_TOKEN=… pnpm traffic:snapshot [--out traffic] [--repo MAKaminski/lineage]
 * Writes traffic/{views,clones,referrers,paths,stars}.csv (upserted, sorted). Run daily by .github/workflows/traffic.yml.
 * Exit codes: 0 ok · 1 bad input (no token) · 2 GitHub API failure.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COLS, fromCsv, mapDaily, mapPaths, mapReferrers, mapStars, toCsv, upsert, type Row } from "./traffic-lib";

const arg = (name: string, dflt: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
};
const repo = arg("repo", "MAKaminski/lineage");
const out = arg("out", "traffic");
const token = process.env.GH_TRAFFIC_TOKEN;
if (!token) {
  console.error("GH_TRAFFIC_TOKEN is required (fine-grained token, repository Administration: read)");
  process.exit(1);
}

async function gh<T>(path: string, accept = "application/vnd.github+json"): Promise<T> {
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    headers: { authorization: `Bearer ${token}`, accept, "x-github-api-version": "2022-11-28" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error(`GitHub ${res.status} on ${path}: ${(await res.text()).slice(0, 200)}`);
    process.exit(2);
  }
  return res.json() as Promise<T>;
}

async function allStars() {
  const acc: { starred_at: string; user: { login: string } | null }[] = [];
  for (let page = 1; page <= 50; page++) { // cap: 5,000 stars
    const batch = await gh<typeof acc>(`/stargazers?per_page=100&page=${page}`, "application/vnd.github.star+json");
    acc.push(...batch);
    if (batch.length < 100) break;
  }
  return acc;
}

const today = new Date().toISOString().slice(0, 10);
const [views, clones, refs, paths, stars] = await Promise.all([
  gh<{ views: { timestamp: string; count: number; uniques: number }[] }>("/traffic/views?per=day"),
  gh<{ clones: { timestamp: string; count: number; uniques: number }[] }>("/traffic/clones?per=day"),
  gh<{ referrer: string; count: number; uniques: number }[]>("/traffic/popular/referrers"),
  gh<{ path: string; title: string; count: number; uniques: number }[]>("/traffic/popular/paths"),
  allStars(),
]);

mkdirSync(out, { recursive: true });
const write = (name: keyof typeof COLS, incoming: Row[], key: (r: Row) => string) => {
  const file = join(out, `${name}.csv`);
  const existing = existsSync(file) ? fromCsv(readFileSync(file, "utf8")) : [];
  const merged = upsert(existing, incoming, key);
  writeFileSync(file, toCsv([...COLS[name]], merged));
  return merged.length;
};

const summary = {
  snapshot_date: today,
  views: write("views", mapDaily(views.views, "views"), (r) => String(r.date)),
  clones: write("clones", mapDaily(clones.clones, "clones"), (r) => String(r.date)),
  referrers: write("referrers", mapReferrers(today, refs), (r) => `${r.snapshot_date}|${r.referrer}`),
  paths: write("paths", mapPaths(today, paths), (r) => `${r.snapshot_date}|${r.path}`),
  stars: write("stars", mapStars(stars), (r) => String(r.login)),
};
if (process.argv.includes("--json")) console.log(JSON.stringify(summary));
else console.error(`traffic snapshot ${today}: ${JSON.stringify(summary)}`);
