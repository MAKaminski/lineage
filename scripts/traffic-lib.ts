/**
 * IN.traffic.snapshot, rule half: pure CSV merge for the GitHub traffic snapshot. No I/O, no clock.
 * GitHub keeps traffic for 14 days only; each daily run upserts into append-only CSVs so history survives.
 */

export type Row = Record<string, string | number>;

/** Parse a CSV written by toCsv (no quoted commas: referrers/paths have commas stripped on the way in). */
export function fromCsv(text: string): Row[] {
  const lines = text.trim().split("\n").filter(Boolean);
  if (lines.length < 2) return [];
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const cells = l.split(",");
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
  });
}

export function toCsv(cols: string[], rows: Row[]): string {
  const clean = (v: string | number | undefined) => String(v ?? "").replace(/[,\n\r]/g, " ");
  return [cols.join(","), ...rows.map((r) => cols.map((c) => clean(r[c])).join(","))].join("\n") + "\n";
}

/** Upsert by key: a newer row for the same key replaces the old one; output sorted by key for stable diffs. */
export function upsert(existing: Row[], incoming: Row[], key: (r: Row) => string): Row[] {
  const m = new Map(existing.map((r) => [key(r), r]));
  for (const r of incoming) m.set(key(r), r);
  return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, r]) => r);
}

export const COLS = {
  views: ["date", "views", "uniques"],
  clones: ["date", "clones", "uniques"],
  referrers: ["snapshot_date", "referrer", "views_14d", "uniques_14d"],
  paths: ["snapshot_date", "path", "title", "views_14d", "uniques_14d"],
  stars: ["starred_at", "login"],
} as const;

/** GitHub API payloads → rows. snapshotDate is passed in (YYYY-MM-DD) so this stays clock-free. */
export function mapDaily(series: { timestamp: string; count: number; uniques: number }[], countCol: "views" | "clones"): Row[] {
  return series.map((d) => ({ date: d.timestamp.slice(0, 10), [countCol]: d.count, uniques: d.uniques }));
}
export function mapReferrers(snapshotDate: string, refs: { referrer: string; count: number; uniques: number }[]): Row[] {
  return refs.map((r) => ({ snapshot_date: snapshotDate, referrer: r.referrer, views_14d: r.count, uniques_14d: r.uniques }));
}
export function mapPaths(snapshotDate: string, paths: { path: string; title: string; count: number; uniques: number }[]): Row[] {
  return paths.map((p) => ({ snapshot_date: snapshotDate, path: p.path, title: p.title, views_14d: p.count, uniques_14d: p.uniques }));
}
export function mapStars(stars: { starred_at: string; user: { login: string } | null }[]): Row[] {
  return stars.filter((s) => s.user).map((s) => ({ starred_at: s.starred_at, login: s.user!.login }));
}
