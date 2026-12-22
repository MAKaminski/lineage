import type { BriefTable, PaperText } from "./schema";

/**
 * MW.brief.extract — rule step (Tier 0, $0). Reads a paper's arXiv HTML (LaTeXML) and keeps what a
 * Bottom line needs: abstract, results / ablation / efficiency / conclusion sections in full, the rest
 * trimmed, and every table parsed into rows. Caps the prompt at ~12K tokens so one Sonnet call costs
 * ~$0.07 instead of ~$0.30 for the whole paper. Falls back to the abstract from the arXiv API.
 */

/** Bump when a rule-owned field (tables) changes shape or cleanup; stored briefs below it are re-parsed for $0. 2 = TeX → text. */
export const EXTRACT_VERSION = 2;
export const MAX_CHARS = 48_000; // ≈ 12K tokens at ~4 chars/token
const KEY_SECTION = /result|experiment|evaluat|ablation|benchmark|conclu|discussion|limitation|deploy|production|efficien|cost|throughput|latency|impact|business|scal/i;
const SKIP_SECTION = /^(\d+(\.\d+)*\s*)?(references|bibliography|acknowledg)/i;
const FULL_SECTION = 6_000;
const SHORT_SECTION = 800;
const MAX_TABLES = 8;

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", minus: "−", times: "×", plusmn: "±" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e.toLowerCase()] ?? m));

const TEX: Record<string, string> = { downarrow: "↓", uparrow: "↑", times: "×", cdot: "·", to: "→", rightarrow: "→", leq: "≤", geq: "≥", pm: "±", approx: "≈", lambda: "λ", alpha: "α", beta: "β", mu: "μ", sigma: "σ", ldots: "…", dots: "…", in: "∈", infty: "∞" };
/** TeX alttext → readable text ("\\mathcal{L}_{\\text{agg}}" → "L_agg", "{}_{\\text{G}}\\,\\downarrow" → "G ↓"). Numbers are untouched. */
export function texToText(t: string): string {
  return t
    .replace(/\\(?:text|mathrm|mathbf|mathcal|mathit|textbf|operatorname|bar|hat|tilde)\{([^{}]*)\}/g, "$1")
    .replace(/\\([a-zA-Z]+)/g, (m, w: string) => TEX[w] ?? "")
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\([{}])/g, "")
    .replace(/\{\}/g, "")
    .replace(/_\{([^{}]*)\}/g, "_$1")
    .replace(/\^\{([^{}]*)\}/g, "^$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Tags → text. Math keeps its TeX alttext (made readable) so numbers inside formulas survive. */
export function toText(html: string): string {
  return decode(
    html
      .replace(/<(script|style|annotation|annotation-xml)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<math\b[^>]*\balttext="([^"]*)"[\s\S]*?<\/math>/gi, (_m, alt: string) => ` ${texToText(decode(alt))} `)
      .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
}

export function parseTables(html: string): BriefTable[] {
  const out: BriefTable[] = [];
  for (const f of html.matchAll(/<figure\b[^>]*class="[^"]*\bltx_table\b[^"]*"[^>]*>([\s\S]*?)<\/figure>/gi)) {
    const body = f[1];
    const cap = body.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i);
    const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((r) => [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => toText(c[1]).replace(/\n/g, " ")))
      .filter((r) => r.some((c) => c));
    if (rows.length >= 2) out.push({ caption: cap ? toText(cap[1]).replace(/\n/g, " ") : "Table", rows: rows.slice(0, 40) });
    if (out.length >= MAX_TABLES) break;
  }
  return out;
}

/** Elements by tag, inner XML. Not for tags that nest in themselves. */
const els = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "gi"))].map((m) => m[1]);
const line = (xml: string) => toText(xml).replace(/\s+/g, " ").trim();
const captionOf = (xml: string) => line(`${els(xml, "label")[0] ?? ""} ${els(xml, "caption")[0] ?? ""}`);

/**
 * Pure: JATS XML → PaperText (ADR 0016). JATS is what medRxiv, bioRxiv and PubMed Central all publish, so one parser covers them.
 * A subsection counts as key when any section above it does ("3.3 Scenarios" under "Results"). Tables published as
 * images have no rows to copy: their captions stay in the text.
 */
export function extractFromJats(xml: string, sourceName: string): PaperText | null {
  const clean = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, " ")
    .replace(/<tex-math\b[\s\S]*?<\/tex-math>/gi, " ")
    .replace(/<xref\b[^>]*ref-type="bibr"[^>]*>[\s\S]*?<\/xref>/gi, " ") // citation marks would read as numbers from the paper
    .replace(/<\/title>/gi, "</title>\n");
  const front = clean.match(/<front\b[\s\S]*?<\/front>/i)?.[0] ?? "";
  const title = line(els(front, "article-title")[0] ?? "");
  const absText = toText(front.match(/<abstract(?![^>]*abstract-type)[^>]*>([\s\S]*?)<\/abstract>/i)?.[1] ?? "").replace(/^Abstract\s*/i, "");
  const tables: BriefTable[] = [];
  const body = (clean.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? "")
    .replace(/<table-wrap\b[^>]*>([\s\S]*?)<\/table-wrap>/gi, (_m, t: string) => {
      const rows = els(t, "tr").map((r) => [...r.matchAll(/<t[dh]\b[^>]*?(?:\/>|>([\s\S]*?)<\/t[dh]>)/gi)].map((c) => line(c[1] ?? ""))).filter((r) => r.some(Boolean));
      if (rows.length < 2) return `<p>${captionOf(t)}</p>`;
      if (tables.length < MAX_TABLES) tables.push({ caption: captionOf(t) || "Table", rows: rows.slice(0, 40) });
      return " ";
    })
    .replace(/<fig\b[^>]*>([\s\S]*?)<\/fig>/gi, (_m, f: string) => `<p>${captionOf(f)}</p>`);

  const sections: { name: string; body: string; key: boolean }[] = [];
  const open: { name: string; key: boolean }[] = [];
  for (const part of body.split(/(?=<sec\b)|(?=<\/sec>)/i)) {
    let rest = part;
    if (/^<\/sec>/i.test(part)) open.pop();
    else if (/^<sec\b/i.test(part)) {
      const h = part.match(/^<sec\b[^>]*>\s*(?:<label\b[^>]*>([\s\S]*?)<\/label>)?\s*(?:<title\b[^>]*>([\s\S]*?)<\/title>)?/i)!;
      const name = line(`${h[1] ?? ""} ${h[2] ?? ""}`);
      open.push({ name, key: KEY_SECTION.test(name) || (open.at(-1)?.key ?? false) });
      rest = part.slice(h[0].length);
    }
    const text = toText(rest);
    const at = open.at(-1);
    if (text && !SKIP_SECTION.test(at?.name ?? "")) sections.push({ name: at?.name ?? "", body: text, key: at?.key ?? false });
  }
  if (!title || (!absText && !sections.length)) return null;

  const head = `TITLE: ${title}\n\nABSTRACT:\n${absText}`;
  const tableBlock = tables.length ? `\n\nTABLES:\n${tables.map(tableText).join("\n\n")}` : "";
  // Long papers: shorten every section evenly, so the discussion at the end is never what gets cut off.
  const render = (full: number, short: number) => sections.map((s) => {
    const cap = s.key ? full : short;
    return `\n\n${s.name ? `## ${s.name}\n` : ""}${s.body.length > cap ? `${s.body.slice(0, cap)} […]` : s.body}`;
  }).join("");
  const room = MAX_CHARS - head.length - tableBlock.length;
  let prose = "";
  for (const [full, short] of [[FULL_SECTION, SHORT_SECTION], [3_000, 600], [1_500, 300], [700, 150]]) { prose = render(full, short); if (prose.length <= room) break; }
  const text = (head + prose.slice(0, Math.max(room, 0)) + tableBlock).slice(0, MAX_CHARS);
  return { arxivId: null, title, source: sections.length ? "full-text" : "abstract", sourceName, text, tables };
}

const tableText = (t: BriefTable) => [t.caption, ...t.rows.map((r) => r.join(" | "))].join("\n").slice(0, 2_500);

/** Pure: HTML string → PaperText. Exported for tests (fixtures/brief). */
export function extractFromHtml(arxivId: string, html: string): PaperText | null {
  const title = toText(html.match(/<h1\b[^>]*class="[^"]*ltx_title_document[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ");
  const abs = html.match(/<div\b[^>]*class="[^"]*\bltx_abstract\b[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?=<(section|div|nav)\b)/i)?.[1]
    ?? html.match(/<div\b[^>]*class="[^"]*\bltx_abstract\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
  const tables = parseTables(html);
  // Tables are read separately: remove them so section text is prose.
  const prose = html.replace(/<figure\b[^>]*class="[^"]*\bltx_table\b[^"]*"[^>]*>[\s\S]*?<\/figure>/gi, " ").replace(/<(section|div)\b[^>]*class="[^"]*\bltx_bibliography\b[^"]*"[^>]*>[\s\S]*$/i, " ");
  const heads = [...prose.matchAll(/<h([2-4])\b[^>]*class="[^"]*\bltx_title\b[^"]*"[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const sections = heads.map((h, i) => {
    const name = toText(h[2]).replace(/\s+/g, " ");
    const end = i + 1 < heads.length ? heads[i + 1].index : prose.length;
    return { name, body: toText(prose.slice((h.index ?? 0) + h[0].length, end)) };
  }).filter((s) => s.body && !SKIP_SECTION.test(s.name));

  const absText = toText(abs).replace(/^Abstract\s*/i, "");
  if (!absText && !sections.length) return null; // not a paper page (must-refuse case)

  const parts = [`TITLE: ${title}`, `ABSTRACT:\n${absText}`];
  for (const s of sections) {
    const cap = KEY_SECTION.test(s.name) ? FULL_SECTION : SHORT_SECTION;
    parts.push(`## ${s.name}\n${s.body.length > cap ? `${s.body.slice(0, cap)} […]` : s.body}`);
  }
  const tableBlock = tables.length ? `\n\nTABLES:\n${tables.map(tableText).join("\n\n")}` : "";
  const room = MAX_CHARS - tableBlock.length;
  const text = (parts.join("\n\n").slice(0, Math.max(room, 8_000)) + tableBlock).slice(0, MAX_CHARS);
  return { arxivId, title, source: "arxiv-html", text, tables };
}

/** Abstract-only fallback from the arXiv Atom API (papers with no HTML build). */
export function extractFromAtom(arxivId: string, xml: string): PaperText | null {
  const entry = xml.match(/<entry>([\s\S]*?)<\/entry>/i)?.[1];
  if (!entry) return null;
  const title = toText(entry.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ");
  const summary = toText(entry.match(/<summary>([\s\S]*?)<\/summary>/i)?.[1] ?? "").replace(/\s+/g, " ");
  if (!summary || /^Error/i.test(title)) return null;
  return { arxivId, title, source: "arxiv-abstract", text: `TITLE: ${title}\n\nABSTRACT:\n${summary}`, tables: [] };
}

export class ExtractError extends Error {
  constructor(public kind: "not_found" | "no_text" | "upstream", msg: string) { super(msg); }
}

/** Fetch HTML; on 404 (no LaTeX build) fall back to the abstract. Never throws on parse, only on network. */
export async function extractPaper(arxivId: string, fetchImpl: typeof fetch = fetch): Promise<PaperText> {
  const ua = { "user-agent": "lineage-graph/1.0 (+https://lineage-graph.vercel.app)" };
  const html = await fetchImpl(`https://arxiv.org/html/${arxivId}`, { headers: ua, signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (html?.ok) {
    const p = extractFromHtml(arxivId, await html.text());
    if (p) return p;
  }
  const atom = await fetchImpl(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`, { headers: ua, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!atom) throw new ExtractError("upstream", "arXiv is not answering right now.");
  if (!atom.ok) throw new ExtractError("upstream", `arXiv answered ${atom.status}.`);
  const p = extractFromAtom(arxivId, await atom.text());
  if (!p) throw new ExtractError("not_found", `arXiv has no paper ${arxivId}.`);
  return p;
}
