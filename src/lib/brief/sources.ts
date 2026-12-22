import type { PaperRef } from "../parse";
import { s2Client, S2Error } from "../s2";
import { getStore, memoPath } from "../store";
import { isFresh } from "../freshness";
import { ExtractError, extractFromJats, toText } from "./extract";
import type { PaperText } from "./schema";

/**
 * MW.brief.sources — rule step (Tier 0, $0): text for papers that are not on arXiv (ADR 0016). First hit wins:
 *   1. medRxiv / bioRxiv: api.biorxiv.org names the JATS XML of the latest version (full text)
 *   2. PubMed Central: NCBI efetch, JATS XML (full text for open-access papers)
 *   3. an abstract: bioRxiv API → PMC → Semantic Scholar → Europe PMC (title must match) → partial brief
 * Only published APIs and the XML they link to: no page scraping, one paper per lookup.
 */

const UA = { "user-agent": "lineage-graph/1.0 (+https://lineage-graph.vercel.app)" };
const RXIV = /^10\.(?:1101|64898)\/(?:\d{4}\.\d{2}\.\d{2}\.)?\d{6,8}$/;
const RXIV_HOST = /^https:\/\/(?:www\.)?(?:med|bio)rxiv\.org\//;

export interface OpenPaper { key: string; arxivId: string | null; doi: string | null; pmcid: string | null; title: string | null; abstract: string | null }

/** DOI or S2 id → which paper this is. A DOI Semantic Scholar has not indexed keeps its doi: key. */
export async function resolveOpenPaper(ref: Extract<PaperRef, { ok: true }>, fetchImpl: typeof fetch): Promise<OpenPaper> {
  const bare: OpenPaper = { key: ref.key, arxivId: null, doi: ref.kind === "doi" ? ref.id : null, pmcid: null, title: null, abstract: null };
  if (ref.kind === "doi") {
    const memo = await getStore().getMemo?.(memoPath.doi(ref.id)).catch(() => null);
    if (memo && !memo.key && isFresh(memo.at, "miss")) return bare;
  }
  try {
    const hit = await s2Client(undefined, fetchImpl).paper(ref.kind === "doi" ? `DOI:${ref.id}` : ref.id);
    const ids = (hit.externalIds ?? {}) as Record<string, unknown>;
    const id = (k: string) => (ids[k] ? String(ids[k]) : null);
    return {
      key: `s2:${String(hit.paperId)}`, arxivId: id("ArXiv"), doi: id("DOI")?.toLowerCase() ?? bare.doi,
      pmcid: id("PubMedCentral")?.replace(/^PMC/i, "") ?? null,
      title: typeof hit.title === "string" ? hit.title : null, abstract: typeof hit.abstract === "string" ? hit.abstract : null,
    };
  } catch (e) {
    if (!(e instanceof S2Error)) throw e;
    if (e.kind !== "not_found") throw new ExtractError("upstream", "Semantic Scholar is busy, so this paper could not be looked up. Reload to retry.");
    if (ref.kind === "doi") return bare;
    throw new ExtractError("not_found", "Semantic Scholar has no paper with this id.");
  }
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const sameTitle = (a: string, b: string) => { const [x, y] = [norm(a), norm(b)]; return !!x && !!y && (x.startsWith(y) || y.startsWith(x)); };
const abstractOnly = (title: string, abstract: string, sourceName: string): PaperText => {
  const [t, a] = [toText(title).replace(/\s+/g, " "), toText(abstract)];
  return { arxivId: null, title: t, source: "abstract", sourceName, text: `TITLE: ${t}\n\nABSTRACT:\n${a}`, tables: [] };
};

interface RxivRow { title?: string; abstract?: string; jatsxml?: string; version?: string }

export async function extractOpenPaper(p: OpenPaper, fetchImpl: typeof fetch = fetch): Promise<PaperText> {
  let refused = false; // a host that has (or may have) the text did not give it to us this time
  const load = async (url: string, ms: number): Promise<Response | null> => {
    const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(ms) }).catch(() => null);
    if (r?.ok) return r;
    if (r?.status !== 404) refused = true;
    return null;
  };
  const jats = async (url: string, name: string): Promise<PaperText | null> => {
    const xml = await (await load(url, 12_000))?.text().catch(() => { refused = true; return null; });
    return xml ? extractFromJats(xml, name) : null;
  };
  let partial: PaperText | null = null;

  if (p.doi && RXIV.test(p.doi)) {
    const hits = await Promise.all((["medrxiv", "biorxiv"] as const).map(async (server) => {
      const body = (await (await load(`https://api.biorxiv.org/details/${server}/${p.doi}`, 10_000))?.json().catch(() => null)) as { collection?: RxivRow[] } | null | undefined;
      const row = [...(body?.collection ?? [])].sort((a, b) => Number(a.version) - Number(b.version)).at(-1);
      return row ? { row, name: server === "medrxiv" ? "medRxiv" : "bioRxiv" } : null;
    }));
    const hit = hits.find((h) => h !== null);
    if (hit) {
      refused = false; // the other server's answer no longer matters
      const full = hit.row.jatsxml && RXIV_HOST.test(hit.row.jatsxml) ? await jats(hit.row.jatsxml, hit.name) : null;
      if (full?.source === "full-text") return full;
      if (hit.row.title && hit.row.abstract) partial = abstractOnly(hit.row.title, hit.row.abstract, hit.name);
    }
  }
  if (p.pmcid && /^\d+$/.test(p.pmcid)) {
    const full = await jats(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${p.pmcid}&rettype=xml`, "PubMed Central");
    if (full?.source === "full-text") return full;
    partial ??= full;
  }
  const retry = refused;
  if (!partial && p.title && p.abstract) partial = abstractOnly(p.title, p.abstract, "Semantic Scholar");
  if (!partial && p.title && p.doi) {
    // Europe PMC sometimes files a DOI under the wrong paper (10.1145/2939672.2939785), so the title has to agree.
    const q = new URLSearchParams({ query: `DOI:"${p.doi}"`, format: "json", resultType: "core" });
    const body = (await (await load(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${q}`, 10_000))?.json().catch(() => null)) as { resultList?: { result?: { title?: string; abstractText?: string }[] } } | null | undefined;
    const row = body?.resultList?.result?.find((r) => r.title && r.abstractText && sameTitle(r.title, p.title!));
    if (row) partial = abstractOnly(row.title!, row.abstractText!, "Europe PMC");
  }
  if (partial) return retry ? { ...partial, retryText: true } : partial;
  if (refused) throw new ExtractError("upstream", "The sites that hold this paper's text are not answering right now. Reload to retry.");
  throw new ExtractError("no_text", "No open full text or abstract was found for this paper on arXiv, medRxiv, bioRxiv, PubMed Central, Semantic Scholar or Europe PMC.");
}
