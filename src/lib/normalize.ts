import { classifyRef } from "./classify";
import type { Author, Node, Primary, RawBundle, RawReference } from "./schema";

export const AUTHOR_CAP = 10; // D7
export const CONTEXT_CAP = 3;
export const CONTEXT_CHARS = 480;

const PRIORITY: Primary[] = ["methodology", "result", "background"];

export function primaryOf(intents: string[] | null | undefined): Primary {
  const set = new Set((intents ?? []).map((i) => i.toLowerCase()));
  return PRIORITY.find((p) => set.has(p)) ?? "untyped";
}

/** Points per reference = 1 + 2 if influential + 1 if methodology (untyped gets no bonus). */
export function pointsOf(influential: boolean, primary: Primary): number {
  return 1 + (influential ? 2 : 0) + (primary === "methodology" ? 1 : 0);
}

export function shortTitle(title: string): string {
  const t = title.trim();
  const colon = t.indexOf(":");
  if (colon > 0 && colon <= 28) return t.slice(0, colon).trim();
  const words = t.split(/\s+/);
  const s = words.slice(0, 3).join(" ");
  return words.length > 3 ? s + "…" : s;
}

const STOP = new Set("a an the of for and to in on with via by from is are be we our you all need using towards toward into at as its it how what when do does can new".split(" "));

/** Git-ish branch label from a title: colon prefix ("LoRA"), else first two significant words. */
export function branchLabel(title: string): string {
  const t = title.trim();
  const colon = t.indexOf(":");
  if (colon > 0 && colon <= 24) return t.slice(0, colon);
  const words = t.replace(/[^A-Za-z0-9\s-]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  const two = words.slice(0, 2).join("-");
  return two.length <= 14 ? two : words[0] ?? t;
}

export function arxivOf(externalIds: Record<string, unknown> | null | undefined): string | null {
  const v = externalIds?.["ArXiv"];
  return typeof v === "string" && v ? v : null;
}

function authorsOf(raw: { authorId?: string | null; name?: string | null }[] | null | undefined): Author[] {
  return (raw ?? []).filter((a) => a.name).map((a) => ({ authorId: a.authorId ?? null, name: a.name as string }));
}

/** Raw references → unbranched nodes. Unresolved refs keep a synthetic id. */
export function toNodes(refs: RawReference[]): Node[] {
  return refs.map((r, i) => {
    const p = r.citedPaper;
    const resolved = !!p?.paperId;
    const influential = !!r.isInfluential;
    const intents = (r.intents ?? []).map((x) => x.toLowerCase());
    const primary = primaryOf(intents);
    const all = authorsOf(p?.authors);
    const title = p?.title?.trim() || "(untitled reference)";
    const junk = classifyRef(p?.title, { resolved, authorCount: all.length }) === "notCitation";
    const dup = r.resolution === "duplicate";
    const skip = junk || dup;
    const year = !junk && typeof p?.year === "number" ? p.year : null;
    return {
      id: resolved ? (p!.paperId as string) : `unresolved:${i}`,
      resolved,
      arxivId: arxivOf(p?.externalIds),
      title,
      short: shortTitle(title),
      year,
      authors: all.slice(0, AUTHOR_CAP),
      authorCount: Math.max(all.length, p?.authorCount ?? 0),
      intents,
      primary,
      influential,
      contexts: [...new Set((r.contexts ?? []).map((c) => c.trim()).filter(Boolean))].slice(0, CONTEXT_CAP).map((c) => (c.length > CONTEXT_CHARS ? c.slice(0, CONTEXT_CHARS - 1) + "…" : c)),
      citationCount: typeof p?.citationCount === "number" ? p.citationCount : null,
      points: skip ? 0 : pointsOf(influential, primary),
      branch: "misc",
      parent: null,
      lane: 0,
      plotted: resolved && year !== null,
      ...(junk ? { kind: "notCitation" as const } : dup ? { kind: "duplicate" as const } : {}),
      ...(r.resolution === "title-match" && resolved ? { resolution: "title-match" as const } : {}),
    };
  });
}

/** key = how the paper was opened: arXiv id or "s2:<hex>" (OPP-2.1). arxivId = its arXiv id when it has one. */
export function headOf(b: RawBundle, key: string) {
  const fromKey = /^(s2|doi):/.test(key) ? null : key;
  return {
    s2PaperId: b.paper.paperId,
    key,
    arxivId: fromKey ?? arxivOf(b.paper.externalIds),
    title: b.paper.title,
    year: typeof b.paper.year === "number" ? b.paper.year : null,
    publicationDate: b.paper.publicationDate ?? null,
    authors: authorsOf(b.paper.authors),
    referenceCount: typeof b.paper.referenceCount === "number" ? b.paper.referenceCount : null,
  };
}
