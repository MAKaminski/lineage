/** FE.url.parse — turn anything a user might paste into a normalized arXiv id. */

const NEW = /^(\d{4}\.\d{4,5})(v\d+)?$/;
const LEGACY = /^([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?$/;

export type ParseResult = { ok: true; id: string } | { ok: false; error: string };

export function parseArxiv(raw: string): ParseResult {
  let s = (raw ?? "").trim();
  if (!s) return { ok: false, error: "Paste an arXiv link or id." };
  // strip protocol + host (arxiv.org, our host, or anything with /abs/ or /pdf/)
  s = s.replace(/^https?:\/\//i, "");
  const path = s.match(/(?:^|\/)(?:abs|pdf)\/(.+)$/i);
  if (path) s = path[1];
  else if (s.includes("/") && !LEGACY.test(s.replace(/v\d+$/, ""))) {
    // host without abs/pdf path, e.g. "arxiv.org/2605.15156" — take last two segments for legacy, last for new
    const parts = s.split("/").filter(Boolean);
    const last = parts[parts.length - 1] ?? "";
    s = NEW.test(last) ? last : parts.slice(-2).join("/");
  }
  s = s.replace(/[?#].*$/, "").replace(/\.pdf$/i, "").replace(/\/+$/, "");
  s = s.replace(/^arxiv:/i, "");
  const n = s.match(NEW);
  if (n) return { ok: true, id: n[1] };
  const l = s.match(LEGACY);
  if (l) return { ok: true, id: l[1] };
  return { ok: false, error: `"${raw.trim()}" is not an arXiv id. Try 2605.15156, an arxiv.org link, or an author name.` };
}

/* ---------- OPP-2.1 (issue #10): any resolved paper, by arXiv id, DOI or Semantic Scholar id ---------- */

export type PaperKind = "arxiv" | "doi" | "s2";
/** key: arXiv id ("1706.03762"), "s2:<40-hex>", or "doi:<doi>" (input only: the server resolves it to one of the other two). */
export type PaperRef = { ok: true; kind: PaperKind; id: string; key: string; path: string } | { ok: false; error: string };

const DOI = /^10\.\d{4,9}\/\S+$/;
const S2ID = /^[0-9a-f]{40}$/;
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i;
/** medRxiv / bioRxiv pages carry the DOI in the path: medrxiv.org/content/10.64898/2026.02.11.25342657v1.full.pdf */
const RXIV_PATH = /^(?:[\w-]+\.)*(?:med|bio)rxiv\.org\/content\/(?=10\.)/i;
/** Their DOI ends at the number; "v1", ".full.pdf", ".abstract" name a version or view of the page and don't resolve. 10.1101 until late 2025, 10.64898 since. */
const RXIV_DOI = /^(10\.(?:1101|64898)\/(?:\d{4}\.\d{2}\.\d{2}\.)?\d{6,8})(?:v\d+)?(?:[./].*)?$/;

/** Route for a paper key: /abs/{arxiv}, /paper/{s2Id} or /doi/{doi}. */
export function pathOfKey(key: string): string {
  if (key.startsWith("s2:")) return `/paper/${key.slice(3)}`;
  if (key.startsWith("doi:")) return `/doi/${key.slice(4)}`;
  return `/abs/${key}`;
}

const ref = (kind: PaperKind, id: string): PaperRef => {
  const key = kind === "arxiv" ? id : `${kind}:${id}`;
  return { ok: true, kind, id, key, path: pathOfKey(key) };
};

/** FE.url.parse: arXiv first (unchanged), then DOI (bare, doi:, doi.org, medrxiv.org, biorxiv.org, /doi/ route), then S2 id (bare, s2:, semanticscholar.org, /paper/ route). */
export function parsePaper(raw: string): PaperRef {
  const a = parseArxiv(raw);
  let s = (raw ?? "").trim();
  if (!s) return { ok: false, error: a.ok ? "" : a.error };
  // a DOI path segment can look like a legacy arXiv id, so DOIs are checked before trusting the arXiv parse
  const doiCand = decodeURIComponent(s.replace(/^https?:\/\//i, "").replace(/^(dx\.)?doi\.org\//i, "").replace(/^[^/]*\/doi\//i, "").replace(RXIV_PATH, "").replace(/^doi:\s*/i, "")).replace(/[?#].*$/, "").replace(/[.,;]+$/, "");
  if (DOI.test(doiCand)) {
    const ax = doiCand.match(ARXIV_DOI);
    if (ax) { const p = parseArxiv(ax[1]); if (p.ok) return ref("arxiv", p.id); }
    return ref("doi", doiCand.toLowerCase().replace(RXIV_DOI, "$1"));
  }
  if (a.ok) return ref("arxiv", a.id);
  s = s.replace(/^https?:\/\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/^s2:\s*/i, "");
  const last = s.split("/").pop() ?? "";
  if (S2ID.test(last.toLowerCase()) && (s === last || /semanticscholar\.org\/paper\//i.test(s) || /\/paper\//.test(s))) return ref("s2", last.toLowerCase());
  return { ok: false, error: `"${raw.trim()}" is not an arXiv id, DOI or Semantic Scholar id. Try 2605.15156, 10.1162/neco.1997.9.8.1735, or an author name.` };
}

/** Route-safe: legacy ids contain "/", so the URL segment may arrive split. */
export function idFromSegments(segments: string | string[]): string {
  return Array.isArray(segments) ? segments.map(decodeURIComponent).join("/") : decodeURIComponent(segments);
}

/** FE.url.parse, author branch (ADR 0004): input that is not an arXiv id but reads like a person's name. */
export function looksLikeName(raw: string): boolean {
  const s = (raw ?? "").trim();
  return s.length >= 3 && s.length <= 120 && /\p{L}/u.test(s) && !/\d/.test(s) && !/[/:?#@]/.test(s);
}

/** ⌘K only: at least two words. A single word ("blame", "theme") is a command there, not a person. */
export function looksLikeFullName(raw: string): boolean {
  return looksLikeName(raw) && /\S\s+\S/.test(raw.trim());
}

/** Short id for display: the arXiv id, else "s2:" + the first 7 hex of the S2 paperId. */
export const idLabel = (h: { arxivId: string | null; s2PaperId: string }) => h.arxivId ?? `s2:${h.s2PaperId.slice(0, 7)}`;
/** Where the id comes from, for prose: "arXiv 1706.03762" or "Semantic Scholar 2e9d221…". */
export const sourceLabel = (h: { arxivId: string | null; s2PaperId: string }) => (h.arxivId ? `arXiv ${h.arxivId}` : `Semantic Scholar ${h.s2PaperId.slice(0, 7)}…`);

/** Checkout key for a reference: its arXiv id, else its Semantic Scholar id (OPP-2.1); null for OpenAlex-only or detached refs. */
export const nodeKey = (n: { arxivId: string | null; id: string; resolved: boolean }): string | null =>
  n.arxivId ?? (n.resolved && S2ID.test(n.id) ? `s2:${n.id}` : null);
