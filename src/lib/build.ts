import { buildGraph } from "./graph";
import { RawBundle, type Graph, type RawReference } from "./schema";
import { fetchOpenAlexReferences, fullNames, isAbbreviated, oaClient, OpenAlexError } from "./openalex";
import { recoverReferences, type RecoverStats } from "./recover";
import { s2Client, S2Error, selectorOf, type RetryPolicy, REQUEST_POLICY } from "./s2";

/**
 * MW.graph.build (live). P1 (approved 2026-11-28): 2 S2 calls per cold build.
 *   1. GET  /paper/{sel}/references  (contexts, intents, influence, authors)
 *   2. POST /paper/batch [{sel}, ...refIds] (HEAD metadata + ref→ref edges)
 * sel = ARXIV:{id} or a 40-hex S2 paperId (OPP-2.1); key = arXiv id or "s2:<hex>".
 * If call 2 is throttled: HEAD via a single GET and lanes mode (no branches).
 */
export interface BuildResult {
  graph: Graph;
  raw: RawBundle;
  s2: { calls: number; ms: number; retries: number; trace: string[] };
  /** OpenAlex fallback (E3); null when S2 supplied the references. */
  oa: { calls: number; ms: number; trace: string[]; error: string | null } | null;
  /** MW.ref.recover (OPP-2.3.E1); null when no detached row needed it. */
  recover: RecoverStats | null;
}

/** Does this bundle still show initials we have not tried to fill in? */
export const needsNames = (raw: RawBundle) => !raw.namesAt && (raw.paper.authors ?? []).some((a) => a.name && isAbbreviated(a.name));

/** MW.author.names: head authors' full names, 1 OpenAlex call per paper, then kept with the bundle. On failure the initials stay and the next build asks again. */
export async function nameAuthors(raw: RawBundle, key: string, fetchImpl: typeof fetch = fetch): Promise<RawBundle> {
  const ext = raw.paper.externalIds ?? {};
  const arxiv = /^(s2|doi):/.test(key) ? ext.ArXiv : key;
  const doi = arxiv ? `10.48550/arXiv.${arxiv}` : ext.DOI;
  if (!needsNames(raw) || typeof doi !== "string") return raw;
  try {
    const work = await oaClient(fetchImpl).work(doi, "authorships");
    return { ...raw, namesAt: new Date().toISOString(), paper: { ...raw.paper, authors: fullNames(raw.paper.authors ?? [], work) } };
  } catch (e) {
    return e instanceof OpenAlexError && e.kind === "not_found" ? { ...raw, namesAt: new Date().toISOString() } : raw;
  }
}

export async function fetchBundle(key: string, policy: RetryPolicy = REQUEST_POLICY, fetchImpl: typeof fetch = fetch) {
  const s2 = s2Client(policy, fetchImpl);
  const sel = selectorOf(key);
  const arxivKey = /^(s2|doi):/.test(key) ? null : key;
  const references = (await s2.references(sel)) as RawReference[];
  const refIds = [...new Set(references.map((r) => r.citedPaper?.paperId).filter((x): x is string => !!x))];

  let paper: Record<string, unknown> | null = null;
  let refEdges: RawBundle["refEdges"] = null;
  try {
    const rows = await s2.batch([sel, ...refIds]);
    paper = rows[0];
    refEdges = rows.slice(1).flatMap((row, i) => {
      if (!row) return [];
      const refs = ((row.references as { paperId?: string | null }[] | undefined) ?? []).map((r) => r.paperId).filter((x): x is string => !!x);
      return [{ id: (row.paperId as string) ?? refIds[i], refs }];
    });
  } catch (e) {
    if (!(e instanceof S2Error) || e.kind === "not_found") throw e;
    paper = await s2.paper(sel); // degraded: lanes mode
  }
  if (!paper) throw new S2Error("not_found", "Semantic Scholar has not indexed this paper.");

  // E3 (ADR 0003): S2 indexed the paper but has no references → take them from OpenAlex.
  // An OpenAlex failure keeps the empty S2 result (served, cached 1 h, not stored); it never fails the request.
  let fallback: { references: RawReference[]; refEdges: RawBundle["refEdges"]; listed: number } | null = null;
  let oa: BuildResult["oa"] = null;
  const ext = (paper.externalIds ?? {}) as Record<string, unknown>;
  const doi = arxivKey ? `10.48550/arXiv.${arxivKey}` : typeof ext.DOI === "string" ? ext.DOI : null;
  if (references.length === 0 && doi) {
    try {
      const r = await fetchOpenAlexReferences(doi, fetchImpl);
      oa = { calls: r.stats.calls, ms: r.stats.ms, trace: r.stats.trace, error: null };
      if (r.refs) fallback = { ...r.refs, listed: r.listed };
    } catch (e) {
      const s = e instanceof OpenAlexError ? e.stats : undefined;
      oa = { calls: s?.calls ?? 0, ms: s?.ms ?? 0, trace: s?.trace ?? [], error: e instanceof OpenAlexError ? `${e.kind}: ${e.message}` : `upstream: ${String(e)}` };
    }
  }

  const parsed = RawBundle.parse({
    paper: {
      paperId: paper.paperId,
      externalIds: paper.externalIds ?? (arxivKey ? { ArXiv: arxivKey } : {}),
      title: paper.title,
      year: paper.year ?? null,
      referenceCount: fallback ? fallback.listed : (paper.referenceCount ?? null),
      publicationDate: paper.publicationDate ?? null,
      authors: paper.authors ?? [],
    },
    references: fallback ? fallback.references : references,
    refEdges: fallback ? fallback.refEdges : refEdges,
    ...(fallback ? { refSource: "openalex" } : {}),
  });
  // OPP-2.3.E1: detached real works → exact OpenAlex title match. First scrape only (stored with the bundle); never throws.
  const { raw: recovered, stats: recover } = await recoverReferences(parsed, fetchImpl).catch(() => ({ raw: parsed, stats: null }));
  const raw = await nameAuthors(recovered, key, fetchImpl);
  return { raw, s2: s2.stats, oa, recover };
}

/** MW.graph.build from long storage: 0 S2 calls. */
export function buildStored(raw: RawBundle, key: string): Graph {
  return buildGraph(raw, key, { source: "stored", s2Calls: 0 });
}

export async function buildLive(key: string, policy?: RetryPolicy, fetchImpl?: typeof fetch): Promise<BuildResult> {
  const { raw, s2, oa, recover } = await fetchBundle(key, policy, fetchImpl);
  return { raw, s2, oa, recover, graph: buildGraph(raw, key, { source: "live", s2Calls: s2.calls }) };
}
