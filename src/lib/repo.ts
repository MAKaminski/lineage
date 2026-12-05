/**
 * MW.repo.papers (ADR 0007): the papers behind a GitHub repository.
 * Rule steps only: read README + CITATION.cff (+ doc files listed by one git-tree call), regex out arXiv ids and DOIs.
 * raw.githubusercontent.com has no API rate limit; api.github.com (tree + description) is optional and degrades.
 */

export const REPO_RE = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;
export const MAX_PAPERS = 8;
const MAX_DOC_FILES = 24;
const DOC_MAX_BYTES = 300_000;
const TIMEOUT_MS = 6_000;

export type RepoRef = { owner: string; name: string };

/** FE.url.parse, repo branch: "owner/name", "github.com/owner/name[/...]", or a full GitHub URL. Not arXiv ids. */
export function parseRepo(raw: string): RepoRef | null {
  let s = (raw ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[?#].*$/, "").replace(/\.git$/i, "").replace(/\/+$/, "");
  const gh = s.match(/^github\.com\/([^/]+)\/([^/]+)/i);
  if (gh) s = `${gh[1]}/${gh[2]}`;
  else if (s.includes(".") && s.split("/")[0].includes(".")) return null; // some other host
  const m = s.match(REPO_RE);
  if (!m) return null;
  if (/^\d{4}\.\d{4,5}/.test(m[2]) || /^\d{7}$/.test(m[2])) return null; // arXiv-shaped (legacy hep-th/9901001)
  return { owner: m[1], name: m[2] };
}

/** arXiv ids in free text: arxiv.org/abs|pdf/ID, arXiv:ID, eprint = {ID}. New-style ids only (legacy ids are rare in READMEs). */
export function extractArxivIds(text: string): string[] {
  const out: string[] = [];
  const add = (id: string) => { const v = id.replace(/v\d+$/, ""); if (!out.includes(v)) out.push(v); };
  for (const m of text.matchAll(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})(?:v\d+)?/gi)) add(m[1]);
  for (const m of text.matchAll(/arxiv[:\s]+(\d{4}\.\d{4,5})(?:v\d+)?/gi)) add(m[1]);
  for (const m of text.matchAll(/eprint\s*=\s*[{"']\s*(\d{4}\.\d{4,5})/gi)) add(m[1]);
  return out;
}

/** DOIs (not arXiv's own 10.48550 DOIs, which are already arXiv ids). */
export function extractDois(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b(10\.\d{4,9}\/[^\s"'<>(){}\[\],;]+[^\s"'<>(){}\[\],;.])/g)) {
    const d = m[1].toLowerCase();
    if (!d.startsWith("10.48550/")) out.add(d);
  }
  return [...out];
}

const DOC_RE = /\.(md|markdown|rst|txt|cff|bib|tex)$/i;
const PRIORITY_RE = /(readme|citation|paper|method|reference|research|algorithm|bibliograph|publication|cite)/i;

/** Which files to read from a tree listing: docs only, likely-citing names first, capped. */
export function pickDocFiles(tree: { path: string; type: string; size?: number }[]): string[] {
  return tree
    .filter((t) => t.type === "blob" && DOC_RE.test(t.path) && (t.size ?? 0) <= DOC_MAX_BYTES && !/(^|\/)(node_modules|vendor|third_party|\.github|test|tests|testdata|fixtures?)\//i.test(t.path) && !/changelog|license|contributing|code_of_conduct|security/i.test(t.path))
    .sort((a, b) => Number(PRIORITY_RE.test(b.path)) - Number(PRIORITY_RE.test(a.path)) || a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path))
    .slice(0, MAX_DOC_FILES)
    .map((t) => t.path);
}

export interface RepoScan {
  repo: { fullName: string; url: string; description: string | null; stars: number | null };
  arxivIds: string[]; // in first-seen order, README first
  foundIn: Record<string, string>; // arxivId → file path
  dois: string[];
  filesRead: number;
  warnings: string[];
}

export class RepoError extends Error {
  kind: "not_found" | "upstream"; // no parameter property: the CLI imports this file under Node type stripping
  constructor(kind: "not_found" | "upstream", message: string) { super(message); this.kind = kind; }
}

type Fetch = typeof fetch;

async function get(f: Fetch, url: string, headers: Record<string, string> = {}): Promise<Response | null> {
  try { return await f(url, { headers: { "user-agent": "lineage-graph", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch { return null; }
}

/** Scan a repository's docs for arXiv ids. 1 optional API call for metadata, 1 for the tree, then raw file reads. */
export async function scanRepo({ owner, name }: RepoRef, f: Fetch = fetch, token = process.env.GITHUB_TOKEN): Promise<RepoScan> {
  const auth: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  const api = (p: string) => get(f, `https://api.github.com/repos/${owner}/${name}${p}`, { accept: "application/vnd.github+json", ...auth });
  const rawStatus: number[] = [];
  const raw = async (path: string) => {
    const r = await get(f, `https://raw.githubusercontent.com/${owner}/${name}/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`);
    rawStatus.push(r?.status ?? 0);
    return r && r.ok ? r.text() : null;
  };
  const warnings: string[] = [];
  let fullName = `${owner}/${name}`, description: string | null = null, stars: number | null = null;

  const meta = await api("");
  if (meta?.status === 404) throw new RepoError("not_found", `GitHub has no public repository ${owner}/${name}.`);
  if (meta?.ok) {
    const j = (await meta.json()) as { full_name?: string; description?: string | null; stargazers_count?: number };
    fullName = j.full_name ?? fullName; description = j.description ?? null; stars = j.stargazers_count ?? null;
  }

  let files: string[] = [];
  const tree = meta?.ok ? await api("/git/trees/HEAD?recursive=1") : null;
  if (tree?.ok) files = pickDocFiles(((await tree.json()) as { tree?: { path: string; type: string; size?: number }[] }).tree ?? []);
  else {
    warnings.push("Only the README and CITATION.cff were read (GitHub's API was unavailable, so docs/ was not scanned).");
    files = ["README.md", "README.rst", "README", "readme.md", "CITATION.cff"];
  }
  // README first, then CITATION.cff, then the rest in priority order
  files.sort((a, b) => Number(/^readme/i.test(b)) - Number(/^readme/i.test(a)) || Number(/^citation\.cff$/i.test(b)) - Number(/^citation\.cff$/i.test(a)));

  const texts = await Promise.all(files.map(async (p) => [p, await raw(p)] as const));
  const read = texts.filter(([, t]) => t !== null) as [string, string][];
  if (!read.length && !meta?.ok) {
    // API down or rate-limited and no raw file came back: every raw 404 means the repo (or its default branch) doesn't exist.
    if (rawStatus.every((st) => st === 404)) throw new RepoError("not_found", `GitHub has no public repository ${owner}/${name}.`);
    throw new RepoError("upstream", `Could not read ${owner}/${name} on GitHub.`);
  }

  const arxivIds: string[] = [];
  const foundIn: Record<string, string> = {};
  const dois = new Set<string>();
  for (const [p, t] of read) {
    for (const id of extractArxivIds(t)) if (!arxivIds.includes(id)) { arxivIds.push(id); foundIn[id] = p; }
    for (const d of extractDois(t)) dois.add(d);
  }
  return { repo: { fullName, url: `https://github.com/${fullName}`, description, stars }, arxivIds, foundIn, dois: [...dois], filesRead: read.length, warnings };
}
