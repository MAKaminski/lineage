import { readFileSync } from "node:fs";

/**
 * Offline OpenAlex for MW.ref.recover (OPP-2.3.E1): replays the title searches recorded in
 * fixtures/oa-recover/search.json (scripts/recover-record.ts). Used by seeds:build and the tests, never at runtime.
 * An unrecorded query throws, so a stale recording fails loudly instead of silently recovering nothing.
 */
export const RECORDED_PATH = "fixtures/oa-recover/search.json";

export function recordedSearches(): Record<string, unknown[]> {
  return JSON.parse(readFileSync(RECORDED_PATH, "utf8")) as Record<string, unknown[]>;
}

export function replayOpenAlex(recorded = recordedSearches(), log?: string[]): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const q = (new URL(String(input)).searchParams.get("filter") ?? "").replace(/^title\.search:/, "");
    log?.push(q);
    if (!(q in recorded)) throw new Error(`unrecorded OpenAlex query "${q}": run pnpm tsx scripts/recover-record.ts`);
    return new Response(JSON.stringify({ results: recorded[q] }), { status: 200 });
  }) as typeof fetch;
}
