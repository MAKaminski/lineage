import type { Brief } from "./schema";

/** Kept out of schema.ts so the client bundle does not pull in zod. */
export const isPartial = (source: Brief["source"]) => source === "arxiv-abstract" || source === "abstract";
/** "medRxiv full text", "arXiv abstract" … */
export const sourceLabel = (b: Pick<Brief, "source" | "sourceName">) => `${b.sourceName ?? "arXiv"} ${isPartial(b.source) ? "abstract" : "full text"}`;
