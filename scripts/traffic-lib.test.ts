import { describe, expect, it } from "vitest";
import { COLS, fromCsv, mapDaily, mapReferrers, mapStars, toCsv, upsert } from "./traffic-lib";

describe("IN.traffic.snapshot merge", () => {
  it("golden: a second day's run keeps day one and replaces overlapping days", () => {
    const day1 = mapDaily([{ timestamp: "2026-12-05T00:00:00Z", count: 10, uniques: 4 }, { timestamp: "2026-12-06T00:00:00Z", count: 3, uniques: 2 }], "views");
    const day2 = mapDaily([{ timestamp: "2026-12-06T00:00:00Z", count: 9, uniques: 5 }, { timestamp: "2026-12-07T00:00:00Z", count: 1, uniques: 1 }], "views");
    const merged = upsert(fromCsv(toCsv([...COLS.views], day1)), day2, (r) => String(r.date));
    expect(merged.map((r) => [r.date, Number(r.views)])).toEqual([["2026-12-05", 10], ["2026-12-06", 9], ["2026-12-07", 1]]);
  });

  it("edge: referrer snapshots from different days are kept side by side, commas stripped", () => {
    const a = mapReferrers("2026-12-06", [{ referrer: "producthunt.com", count: 40, uniques: 22 }]);
    const b = mapReferrers("2026-12-07", [{ referrer: "news.ycombinator.com", count: 5, uniques: 5 }, { referrer: "a,b", count: 1, uniques: 1 }]);
    const csv = toCsv([...COLS.referrers], upsert(a, b, (r) => `${r.snapshot_date}|${r.referrer}`));
    expect(fromCsv(csv)).toHaveLength(3);
    expect(csv).toContain("a b");
  });

  it("must-refuse: deleted users (null) never become star rows; re-stars do not duplicate", () => {
    const rows = mapStars([{ starred_at: "2026-12-04T10:00:00Z", user: { login: "x" } }, { starred_at: "2026-12-04T11:00:00Z", user: null }]);
    expect(rows).toEqual([{ starred_at: "2026-12-04T10:00:00Z", login: "x" }]);
    expect(upsert(rows, rows, (r) => String(r.login))).toHaveLength(1);
  });

  it("empty file parses to no rows", () => {
    expect(fromCsv("")).toEqual([]);
    expect(fromCsv("date,views,uniques\n")).toEqual([]);
  });
});
