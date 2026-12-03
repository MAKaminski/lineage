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
