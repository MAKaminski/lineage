import { buildGraph } from "./graph";
import { RawBundle, type Graph, type RawReference } from "./schema";
import { s2Client, S2Error, type RetryPolicy, REQUEST_POLICY } from "./s2";

/**
 * MW.graph.build (live). P1 (approved 2026-11-28): 2 S2 calls per cold build.
 *   1. GET  /paper/ARXIV:{id}/references  (contexts, intents, influence, authors)
 *   2. POST /paper/batch [ARXIV:{id}, ...refIds] (HEAD metadata + ref→ref edges)
 * If call 2 is throttled: HEAD via a single GET and lanes mode (no branches).
 */
export interface BuildResult { graph: Graph; raw: RawBundle; s2: { calls: number; ms: number; retries: number; trace: string[] }; }

export async function fetchBundle(arxivId: string, policy: RetryPolicy = REQUEST_POLICY, fetchImpl: typeof fetch = fetch) {
  const s2 = s2Client(policy, fetchImpl);
  const references = (await s2.references(arxivId)) as RawReference[];
  const refIds = [...new Set(references.map((r) => r.citedPaper?.paperId).filter((x): x is string => !!x))];

  let paper: Record<string, unknown> | null = null;
  let refEdges: RawBundle["refEdges"] = null;
  try {
    const rows = await s2.batch([`ARXIV:${arxivId}`, ...refIds]);
    paper = rows[0];
    refEdges = rows.slice(1).flatMap((row, i) => {
      if (!row) return [];
      const refs = ((row.references as { paperId?: string | null }[] | undefined) ?? []).map((r) => r.paperId).filter((x): x is string => !!x);
      return [{ id: (row.paperId as string) ?? refIds[i], refs }];
    });
  } catch (e) {
    if (!(e instanceof S2Error) || e.kind === "not_found") throw e;
    paper = await s2.paper(arxivId); // degraded: lanes mode
  }
  if (!paper) throw new S2Error("not_found", "Semantic Scholar has not indexed this paper.");

  const raw = RawBundle.parse({
    paper: {
      paperId: paper.paperId,
      externalIds: paper.externalIds ?? { ArXiv: arxivId },
      title: paper.title,
      year: paper.year ?? null,
      referenceCount: paper.referenceCount ?? null,
      publicationDate: paper.publicationDate ?? null,
      authors: paper.authors ?? [],
    },
    references,
    refEdges,
  });
  return { raw, s2: s2.stats };
}

/** MW.graph.build from long storage: 0 S2 calls. */
export function buildStored(raw: RawBundle, arxivId: string): Graph {
  return buildGraph(raw, arxivId, { source: "stored", s2Calls: 0 });
}

export async function buildLive(arxivId: string, policy?: RetryPolicy, fetchImpl?: typeof fetch): Promise<BuildResult> {
  const { raw, s2 } = await fetchBundle(arxivId, policy, fetchImpl);
  return { raw, s2, graph: buildGraph(raw, arxivId, { source: "live", s2Calls: s2.calls }) };
}
