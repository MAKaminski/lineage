#!/usr/bin/env node
/**
 * lineage — CLI generated from src/commands.ts. Grammar: lineage <noun> <verb> [flags].
 * Data → stdout, progress → stderr. Exit: 0 ok · 1 user error · 2 upstream/system error.
 * Runs on Node ≥ 24 (built-in TypeScript type stripping), no build step.
 */
import { execFile } from "node:child_process";
import { cliCommands, type Command } from "../src/commands.ts";
import { parsePaper, pathOfKey } from "../src/lib/parse.ts";
import { mergesText } from "../src/lib/merges-text.ts";
import { parseRepo } from "../src/lib/repo.ts";

const API = (process.env.LINEAGE_API ?? "https://lineage-graph.vercel.app").replace(/\/$/, "");
const out = (s: string) => process.stdout.write(s + "\n");
const err = (s: string) => process.stderr.write(s + "\n");
const isTTY = process.stdout.isTTY;
const c = (code: string, s: string) => (isTTY ? `\x1b[${code}m${s}\x1b[0m` : s);

class UserError extends Error {}
class UpstreamError extends Error {}

function help(cmd?: Command): string {
  if (cmd) {
    const flags = (cmd.flags ?? []).map((f) => `  --${f.name}${f.type === "boolean" ? "" : ` <${f.type}>`}`.padEnd(24) + f.help + (f.default !== undefined ? ` (default ${f.default})` : ""));
    return [`lineage ${cmd.noun} ${cmd.verb}${cmd.arg ? ` <${cmd.arg.name}>` : ""}`, "", cmd.help, cmd.arg ? `\n  <${cmd.arg.name}>`.padEnd(25) + cmd.arg.help : "", flags.length ? "\nFlags:\n" + flags.join("\n") : "", `\nCalls: ${cmd.endpoint}${cmd.returns ? ` · --json returns ${cmd.returns}` : ""}`].filter(Boolean).join("\n");
  }
  const rows = cliCommands.map((x) => `  ${`${x.noun} ${x.verb}${x.arg ? ` <${x.arg.name}>` : ""}`.padEnd(30)}${x.help}`);
  return ["lineage — git log --graph for research papers", "", "Usage: lineage <noun> <verb> [flags]", "", "Commands:", ...rows, "", "Global: --help · --json · env LINEAGE_API (default https://lineage-graph.vercel.app)", "Exit codes: 0 ok · 1 bad input · 2 upstream fail", "Data from Semantic Scholar (https://www.semanticscholar.org/?utm_source=api) and OpenAlex (https://openalex.org)"].join("\n");
}

function parseFlags(argv: string[], cmd: Command) {
  const flags: Record<string, string | boolean> = {};
  const pos: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { pos.push(a); continue; }
    const [k, inline] = a.slice(2).split("=", 2);
    if (k === "help") { flags.help = true; continue; }
    const def = cmd.flags?.find((f) => f.name === k);
    if (!def) throw new UserError(`unknown flag --${k} for "${cmd.noun} ${cmd.verb}"`);
    if (def.type === "boolean") flags[k] = true;
    else { const v = inline ?? argv[++i]; if (v === undefined) throw new UserError(`--${k} needs a value`); flags[k] = v; }
  }
  return { flags, pos };
}

async function getJson(path: string): Promise<{ text: string; data: unknown }> {
  err(c("2", `→ GET ${API}${path}`));
  let r: Response;
  try { r = await fetch(API + path, { signal: AbortSignal.timeout(30_000) }); } catch (e) { throw new UpstreamError(`could not reach ${API}: ${String(e)}`); }
  const text = await r.text();
  if (r.status === 404) throw new UserError(path.startsWith("/api/author") ? "OpenAlex has no author with this id." : path.startsWith("/api/repo") ? JSON.parse(text).message ?? "GitHub has no such public repository." : "Semantic Scholar hasn't indexed this paper yet (new papers can lag a few days).");
  if (r.status === 400) throw new UserError(JSON.parse(text).message ?? "bad request");
  if (!r.ok) throw new UpstreamError(`upstream ${r.status}: ${(() => { try { return JSON.parse(text).message; } catch { return text.slice(0, 120); } })()}`);
  return { text, data: JSON.parse(text) };
}

type G = { head: { title: string; year: number | null; arxivId: string | null; key?: string }; stats: { refs: number; resolved: number; hhi: number; totalPoints: number }; nodes: { title: string; short: string; year: number | null; primary: string; influential: boolean; points: number; branch: string }[]; people: { name: string; score: number; papers: number; paperShorts: string[]; math: string; stake: number }[]; branches: { name: string; points: number; stake: number; nodes: string[] }[] };

const TYPE_COL: Record<string, string> = { methodology: "34", result: "33", background: "37", untyped: "90" };

async function run(cmd: Command, flags: Record<string, string | boolean>, pos: string[]) {
  if (cmd.noun === "seeds") {
    const { text, data } = await getJson("/seeds/index.json");
    if (flags.json) return out(text.trim());
    for (const s of data as { arxivId: string; title: string; year: number }[]) out(`${c("32", "*")} ${c("33", s.arxivId.padEnd(11))} ${s.title} ${c("2", `(${s.year})`)}`);
    return;
  }
  if (cmd.noun === "author") return runAuthor(cmd, flags, pos);
  if (cmd.noun === "repo") return runRepo(flags, pos);
  if (cmd.noun === "highlights") return runHighlights(flags);
  const raw = pos[0];
  if (!raw) throw new UserError(`missing <paper>. Try: lineage ${cmd.noun} ${cmd.verb} 2605.15156 (or doi:10.x/y, s2:<id>)`);
  const p = parsePaper(raw);
  if (!p.ok) throw new UserError(p.error);
  let url = `${API}${p.path}`;

  if (cmd.verb === "checkout") {
    if (flags.print) return out(url);
    out(url);
    const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
    execFile(opener, [url], () => {});
    return;
  }

  const { text, data } = await getJson(`/api/graph/${p.key}`);
  const g = data as G;
  if (g.head?.key) url = `${API}${pathOfKey(g.head.key)}`; // a DOI resolves to /abs or /paper
  if (cmd.verb === "map") {
    if (flags.json) return out(text.trim());
    out(`${c("1", g.head.title)} (${g.head.year ?? "?"}) · ${g.stats.refs} references, ${g.stats.resolved} resolved`);
    const rows = [...g.nodes].sort((a, b) => b.points - a.points || (b.year ?? 0) - (a.year ?? 0));
    const shown = flags.all ? rows : rows.slice(0, 12);
    for (const n of shown) {
      const t = n.title.length > 44 ? n.title.slice(0, 43) + "…" : n.title;
      out(`  ${c(TYPE_COL[n.primary] ?? "37", n.primary.padEnd(11))}  ${(t + " ").padEnd(46, ".")} ${String(n.year ?? "—").padEnd(5)} ${n.influential ? c("1", "influential") : ""}`);
    }
    if (!flags.all && rows.length > shown.length) out(c("2", `  + ${rows.length - shown.length} more  (--all to list)`));
    out(`open in browser: ${url}`);
  } else if (cmd.verb === "blame") {
    const top = Number(flags.top ?? 10);
    if (!Number.isInteger(top) || top < 1) throw new UserError("--top must be a positive integer");
    const people = g.people.slice(0, top);
    if (flags.json) return out(JSON.stringify(people));
    out(`  #  ${"AUTHOR".padEnd(24)} ${"PAPERS".padEnd(26)} ${"MATH".padEnd(34)} SCORE`);
    people.forEach((x, i) => out(`${String(i + 1).padStart(3)}  ${x.name.slice(0, 24).padEnd(24)} ${x.paperShorts.slice(0, 2).join(", ").slice(0, 26).padEnd(26)} ${x.math.split(" = ")[0].slice(0, 34).padEnd(34)} ${String(x.score).padStart(5)}`));
  } else if (cmd.verb === "merges") {
    const gm = data as Parameters<typeof mergesText>[0];
    if (flags.json) return out(JSON.stringify(gm.convergence ?? []));
    for (const l of mergesText({ ...gm, convergence: gm.convergence ?? [], merges: gm.merges ?? [] })) out(l);
  } else if (cmd.verb === "stakes") {
    if (flags.json) return out(JSON.stringify(g.branches));
    for (const b of g.branches) out(`  ${b.name.padEnd(18)} ${String(b.points).padStart(4)} / ${g.stats.totalPoints} pts  ${(b.stake * 100).toFixed(1).padStart(5)}%  ${"█".repeat(Math.round(b.stake * 40))}`);
    out(`  HHI ${g.stats.hhi.toFixed(2)}`);
  }
}

type RP = { repo: { fullName: string; description: string | null; stars: number | null }; papers: { arxivId: string; foundIn: string; status: string; message: string | null; title: string | null; year: number | null; refs: number | null; branches: { name: string; stake: number }[] }[]; arxivIdsFound: number; dois: string[]; filesRead: number; warnings: string[] };

/** lineage repo map <owner/name> (ADR 0007): the papers behind a repo, each with its top idea branches. */
async function runRepo(flags: Record<string, string | boolean>, pos: string[]) {
  const ref = parseRepo(pos[0] ?? "");
  if (!ref) throw new UserError(`expected <owner/name>. Try: lineage repo map moov-io/watchman`);
  const { text, data } = await getJson(`/api/repo/${ref.owner}/${ref.name}`);
  if (flags.json) return out(text.trim());
  const r = data as RP;
  out(`${c("1", r.repo.fullName)}${r.repo.stars !== null ? c("2", ` ★ ${r.repo.stars}`) : ""}${r.repo.description ? ` · ${r.repo.description}` : ""}`);
  if (!r.papers.length) out(`  this repo cites no arXiv papers (${r.filesRead} doc files read)`);
  for (const p of r.papers) {
    if (p.status !== "ok") { out(`  ${c("33", p.arxivId.padEnd(11))} ${c("2", `${p.message ?? p.status}  (${p.foundIn})`)}`); continue; }
    out(`  ${c("33", p.arxivId.padEnd(11))} ${(p.title ?? "").slice(0, 60)} ${c("2", `(${p.year ?? "?"}) · ${p.refs} refs · ${p.foundIn}`)}`);
    out(`  ${" ".repeat(11)} ${p.branches.map((b) => `${b.name} ${(b.stake * 100).toFixed(0)}%`).join("  ")}`);
  }
  if (r.dois.length) out(c("2", `  + ${r.dois.length} DOI${r.dois.length > 1 ? "s" : ""} not on arXiv (not mapped)`));
  for (const w of r.warnings) err(c("33", `  ! ${w}`));
  out(`open in browser: ${API}/repo/${r.repo.fullName}`);
}

type HI = { kind: string; key: string; label: string; href: string; people: number; prevPeople: number; isNew: boolean };
type HS = { query: string; clicks: number; prevClicks: number; isNew: boolean };
type HL = { status: "ok" | "empty" | "off" | "unavailable"; generatedAt: string | null; papers: HI[]; authors: HI[]; repos: HI[]; searches?: HS[]; searchesStatus?: string; post: string; note: string };

/** lineage highlights list (ADR 0013). Exit 2 when the source is unavailable; off/empty is not an error (exit 0). */
async function runHighlights(flags: Record<string, string | boolean>) {
  const { text, data } = await getJson("/api/highlights");
  const h = data as HL;
  if (h.status === "unavailable") throw new UpstreamError(h.note);
  if (flags.json) return out(text.trim());
  if (flags.post) return out(h.post || h.note);
  if (h.status !== "ok") return out(c("2", h.note));
  out(c("2", `trending on lineage · last 7 days · updated ${h.generatedAt?.slice(0, 10) ?? "?"}`));
  for (const [title, items] of [["papers", h.papers], ["authors", h.authors], ["repos", h.repos]] as const) {
    if (!items.length) continue;
    out(c("1", title));
    items.forEach((i, n) => {
      const d = i.isNew ? c("32", "new") : i.people > i.prevPeople ? c("32", `↑${i.people - i.prevPeople}`) : i.people < i.prevPeople ? c("2", `↓${i.prevPeople - i.people}`) : c("2", "=");
      out(`  ${n + 1}. ${i.kind === "repo" ? "" : c("33", i.key.padEnd(12)) + " "}${i.label.slice(0, 60)} ${c("2", `${i.people} people`)} ${d}`);
    });
  }
  const searches = h.searches ?? [];
  if (searches.length) {
    out(c("1", "searches that found lineage") + c("2", " (google clicks, 7 days ending 3 days ago)"));
    searches.forEach((s, n) => {
      const d = s.isNew ? c("32", "new") : s.clicks > s.prevClicks ? c("32", `↑${s.clicks - s.prevClicks}`) : s.clicks < s.prevClicks ? c("2", `↓${s.prevClicks - s.clicks}`) : c("2", "=");
      out(`  ${n + 1}. "${s.query}" ${c("2", `${s.clicks} clicks`)} ${d}`);
    });
  } else if (h.searchesStatus === "unavailable") out(c("2", "searches: unavailable today"));
  out(`open in browser: ${API}/#trending`);
}

type Cand = { id: string; name: string; works: number; citedBy: number; orcid: string | null; institution: string | null };
type TL = { author: Cand; works: { year: number | null; date: string | null; type: string; title: string; venue: string | null; arxivId: string | null; citedBy: number; authorCount: number; position: number | null }[]; stats: { works: number; onArxiv: number; citedBy: number; firstYear: number | null; lastYear: number | null } };
const WT_COL: Record<string, string> = { article: "34", preprint: "32", conference: "35", thesis: "33", book: "36", other: "90" };

/** lineage author search <name> · lineage author timeline <A…|name> (ADR 0004). */
async function runAuthor(cmd: Command, flags: Record<string, string | boolean>, pos: string[]) {
  const arg = pos.join(" ").trim();
  if (!arg) throw new UserError(`missing <${cmd.arg?.name}>. Try: lineage author ${cmd.verb} "Guillermo Navas-Palencia"`);
  let id = /^a\d+$/i.test(arg) ? arg.toUpperCase() : null;
  if (!id) {
    if (arg.length < 3) throw new UserError("type a name of at least 3 characters");
    const { text, data } = await getJson(`/api/author/search?q=${encodeURIComponent(arg)}`);
    const cands = data as Cand[];
    if (cmd.verb === "search") {
      if (flags.json) return out(text.trim());
      if (!cands.length) return out("no author found");
      for (const x of cands) out(`${c("33", x.id.padEnd(12))} ${x.name.padEnd(28)} ${c("2", [x.institution, `${x.works} works`, x.orcid ? `ORCID ${x.orcid}` : null].filter(Boolean).join(" · "))}`);
      return out(c("2", `next: lineage author timeline <id>`));
    }
    if (cands.length !== 1) throw new UserError(cands.length ? `${cands.length} people match "${arg}"; run lineage author search "${arg}" and pass an id` : `no author found for "${arg}"`);
    id = cands[0].id;
  } else if (cmd.verb === "search") throw new UserError("search takes a name; for an id use lineage author timeline");
  const { text, data } = await getJson(`/api/author/${id}`);
  const t = data as TL;
  const works = flags.arxiv ? t.works.filter((w) => w.arxivId) : t.works;
  if (flags.json) return out(flags.arxiv ? JSON.stringify({ ...t, works }) : text.trim());
  out(`${c("1", t.author.name)} · ${t.stats.works} works ${t.stats.firstYear ?? "?"}–${t.stats.lastYear ?? "?"} · ${t.stats.onArxiv} on arXiv · cited ${t.stats.citedBy}`);
  let year: number | null | undefined;
  for (const w of works) {
    if (w.year !== year) { year = w.year; out(c("2", `  ${w.year ?? "undated"}`)); }
    const title = w.title.length > 56 ? w.title.slice(0, 55) + "…" : w.title;
    out(`  ${c(WT_COL[w.type] ?? "37", "*")} ${c(WT_COL[w.type] ?? "37", w.type.padEnd(10))} ${title.padEnd(57)} ${w.arxivId ? c("33", w.arxivId) : c("2", (w.venue ?? "").slice(0, 24))}`);
  }
  out(`open in browser: ${API}/author/${t.author.id}`);
}

async function main(argv: string[]) {
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h" || argv[0] === "help") return out(help());
  const [noun, verb, ...rest] = argv;
  const cmd = cliCommands.find((x) => x.noun === noun && x.verb === verb);
  if (!cmd) throw new UserError(`unknown command "${[noun, verb].filter(Boolean).join(" ")}". Run lineage --help.`);
  const { flags, pos } = parseFlags(rest, cmd);
  if (flags.help) return out(help(cmd));
  await run(cmd, flags, pos);
}

export { help };

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("lineage.ts")) {
  main(process.argv.slice(2)).then(
    () => process.exit(0),
    (e) => {
      err(`${c("31", "error:")} ${e instanceof Error ? e.message : String(e)}`);
      process.exit(e instanceof UserError ? 1 : 2);
    },
  );
}
