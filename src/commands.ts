/**
 * The one command registry. CLI commands, ⌘K palette entries, keyboard shortcuts, MCP tools (/mcp),
 * route stubs and the ARCHITECTURE.md interface tables are all generated from this list.
 * Grammar: `lineage <noun> <verb> [flags]`.
 */

export type Surface = "cli" | "palette" | "shortcut" | "mcp";

export interface CommandFlag {
  name: string;
  type: "boolean" | "number" | "string";
  help: string;
  default?: string | number | boolean;
}

export interface Command {
  id: string;
  noun: "paper" | "author" | "repo" | "seeds" | "highlights" | "briefs" | "view" | "app";
  verb: string;
  title: string;
  help: string;
  surfaces: Surface[];
  /** Positional arg, e.g. arxivId */
  arg?: { name: string; help: string };
  flags?: CommandFlag[];
  shortcut?: string;
  /** Where the UI does it */
  route?: string;
  /** Middleware endpoint it calls, or "none" (payload already in hand) */
  endpoint: string;
  /** Process IDs from processes.yaml it triggers */
  processes: string[];
  /** Return schema name (schema.ts) for --json */
  returns?: string;
}

const json: CommandFlag = { name: "json", type: "boolean", help: "Print the same JSON the API returns" };

export const commands: Command[] = [
  // ---- paper (CLI + palette) ----
  {
    id: "paper.map", noun: "paper", verb: "map", title: "Map a paper (log --graph)",
    help: "Build the lineage graph of an arXiv paper",
    surfaces: ["cli", "palette", "shortcut", "mcp"], shortcut: "1",
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" },
    flags: [{ name: "all", type: "boolean", help: "List every reference, not just the top 12" }, json],
    route: "/abs/[id]?tab=graph", endpoint: "GET /api/graph/[id]",
    processes: ["FE.url.parse", "MW.graph.build", "FE.paper.render"], returns: "Graph",
  },
  {
    id: "paper.blame", noun: "paper", verb: "blame", title: "blame — who the lineage traces back to",
    help: "Rank the people this paper's lineage traces back to",
    surfaces: ["cli", "palette", "shortcut", "mcp"], shortcut: "2",
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" },
    flags: [{ name: "top", type: "number", help: "How many people", default: 10 }, json],
    route: "/abs/[id]?tab=blame", endpoint: "GET /api/graph/[id]",
    processes: ["MW.people.rank", "FE.paper.render"], returns: "Person[]",
  },
  {
    id: "paper.stakes", noun: "paper", verb: "stakes", title: "stakes — cap table of ideas",
    help: "Share of influence by idea branch, with HHI",
    surfaces: ["cli", "palette", "shortcut", "mcp"], shortcut: "3",
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" }, flags: [json],
    route: "/abs/[id]?tab=stakes", endpoint: "GET /api/graph/[id]",
    processes: ["MW.branch.assign", "FE.paper.render"], returns: "Branch[]",
  },
  {
    id: "paper.brief", noun: "paper", verb: "brief", title: "brief — purpose, findings, dollars",
    help: "The paper's Bottom line: what it set out to prove, what it found (with its numbers) and what that is worth in dollars, plus metrics, flow, benefits, costs and tables",
    surfaces: ["palette", "shortcut", "mcp"], shortcut: "4",
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" }, flags: [json],
    route: "/abs/[id]?tab=brief", endpoint: "GET /api/brief/[id]",
    processes: ["MW.brief.serve", "BE.brief.store", "MW.brief.budget", "MW.brief.extract", "MW.brief.sources", "AI.brief.write", "MW.brief.validate", "FE.brief.render"], returns: "Brief",
  },
  {
    id: "paper.merges", noun: "paper", verb: "merges", title: "merges — where idea branches converge",
    help: "Per branch pair, the most recent shared ancestor (merge-base), or independent at depth 1",
    surfaces: ["cli", "palette", "mcp"],
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" }, flags: [json],
    route: "/abs/[id]?tab=graph", endpoint: "GET /api/graph/[id]",
    processes: ["MW.merge.assign", "MW.merge.base", "FE.paper.render"], returns: "Convergence[]",
  },
  {
    id: "paper.checkout", noun: "paper", verb: "checkout", title: "Checkout (re-root on a paper)",
    help: "Open a paper's lineage; in the UI, re-root on the selected commit",
    surfaces: ["cli", "palette", "shortcut"], shortcut: "Enter",
    arg: { name: "paper", help: "arXiv id or URL, DOI (doi:10.x/y) or Semantic Scholar id (s2:<id>)" },
    flags: [{ name: "print", type: "boolean", help: "Print the URL instead of opening a browser" }],
    route: "/abs/[id]", endpoint: "GET /api/graph/[id]",
    processes: ["FE.url.parse", "MW.graph.build", "FE.paper.render"], returns: "{ url: string }",
  },
  // ---- author (ADR 0004): a person's works on a timeline ----
  {
    id: "author.search", noun: "author", verb: "search", title: "Find an author",
    help: "Find people by name (names are ambiguous; pick by institution or ORCID)",
    surfaces: ["cli", "palette", "mcp"],
    arg: { name: "name", help: "Author name as it appears on papers" }, flags: [json],
    route: "/author?q=[name]", endpoint: "GET /api/author/search?q=",
    processes: ["FE.url.parse", "MW.author.search"], returns: "AuthorCandidate[]",
  },
  {
    id: "author.timeline", noun: "author", verb: "timeline", title: "Author timeline",
    help: "Every work of one author by year; arXiv papers link to their lineage",
    surfaces: ["cli", "mcp"],
    arg: { name: "authorId", help: "OpenAlex author id (A…) or a name with exactly one match" },
    flags: [{ name: "arxiv", type: "boolean", help: "Only works with an arXiv id" }, json],
    route: "/author/[id]", endpoint: "GET /api/author/[id]",
    processes: ["MW.author.timeline", "FE.author.render"], returns: "AuthorTimeline",
  },
  // ---- repo (ADR 0007): the papers behind a GitHub repository ----
  {
    id: "repo.map", noun: "repo", verb: "map", title: "Map a repo's papers",
    help: "Find the arXiv papers a GitHub repo cites (README, CITATION.cff, docs) and map each one",
    surfaces: ["cli", "palette", "mcp"],
    arg: { name: "repo", help: "owner/name or a github.com URL" }, flags: [json],
    route: "/repo/[owner]/[name]", endpoint: "GET /api/repo/[owner]/[name]",
    processes: ["FE.url.parse", "MW.repo.papers", "MW.graph.build", "FE.repo.render"], returns: "RepoPapers",
  },
  {
    id: "seeds.list", noun: "seeds", verb: "list", title: "Seeds: the memory lineage",
    help: "List the five pre-built demo graphs", surfaces: ["cli", "palette"],
    flags: [json], route: "/", endpoint: "GET /seeds/index.json",
    processes: ["BE.seed.build"], returns: "Seed[]",
  },
  // ---- highlights (ADR 0013): what people looked up this week ----
  {
    id: "highlights.list", noun: "highlights", verb: "list", title: "Trending on Lineage",
    help: "This week's most looked-up papers, authors and repos (ranked by Tier 0 rules, refreshed daily)",
    surfaces: ["cli", "palette", "mcp"],
    flags: [{ name: "post", type: "boolean", help: "Print the ready-to-paste post text" }, json],
    route: "/#trending", endpoint: "GET /api/highlights",
    processes: ["MW.highlights.read", "FE.highlights.render"], returns: "Highlights",
  },
  // ---- briefs (ADR 0014 B11): every paper that has a brief ----
  {
    id: "briefs.list", noun: "briefs", verb: "list", title: "All briefs",
    help: "Every paper Lineage has briefed, newest first, with its purpose",
    surfaces: ["palette", "mcp"],
    flags: [{ name: "limit", type: "number", help: "How many", default: 50 }, json],
    route: "/briefs", endpoint: "GET /api/briefs",
    processes: ["MW.briefs.list", "BE.briefs.index", "FE.briefs.render", "FE.briefs.live"], returns: "{ total, briefs: BriefIndexEntry[] }",
  },
  // ---- view actions (UI only: palette + shortcuts, payload already in hand) ----
  { id: "view.replay", noun: "view", verb: "replay", title: "Replay history", help: "Grow the graph year by year", surfaces: ["palette", "shortcut"], shortcut: "r", route: "/abs/[id]", endpoint: "none", processes: ["FE.paper.render"] },
  { id: "view.next", noun: "view", verb: "next", title: "Next commit", help: "Move selection down", surfaces: ["shortcut"], shortcut: "j", route: "/abs/[id]", endpoint: "none", processes: ["FE.paper.render"] },
  { id: "view.prev", noun: "view", verb: "prev", title: "Previous commit", help: "Move selection up", surfaces: ["shortcut"], shortcut: "k", route: "/abs/[id]", endpoint: "none", processes: ["FE.paper.render"] },
  { id: "view.open", noun: "view", verb: "open", title: "Open on arXiv / Semantic Scholar / OpenAlex", help: "Open the selected commit in a new tab", surfaces: ["palette", "shortcut"], shortcut: "o", route: "/abs/[id]", endpoint: "external link", processes: [] },
  { id: "view.filter", noun: "view", verb: "filter", title: "Cycle citation-type filter", help: "Show all / methodology / result / background / untyped", surfaces: ["palette", "shortcut"], shortcut: "f", route: "/abs/[id]", endpoint: "none", processes: ["FE.paper.render"] },
  { id: "view.merges", noun: "view", verb: "merges", title: "Toggle merge edges", help: "Show every other earlier reference a paper cites as a dashed merge", surfaces: ["palette", "shortcut"], shortcut: "m", route: "/abs/[id]", endpoint: "none", processes: ["FE.paper.render"] },
  { id: "view.ascii", noun: "view", verb: "ascii", title: "Copy ASCII graph", help: "Copy the graph as text for Slack, HN or GitHub", surfaces: ["palette", "shortcut"], shortcut: "a", route: "/abs/[id]", endpoint: "none", processes: [] },
  { id: "view.share", noun: "view", verb: "share", title: "Copy share link", help: "Copy this paper's lineage URL", surfaces: ["palette", "shortcut"], shortcut: "s", route: "/abs/[id]", endpoint: "none", processes: [] },
  { id: "view.card", noun: "view", verb: "card", title: "Open share card", help: "Open the social image for this paper", surfaces: ["palette"], route: "/abs/[id]", endpoint: "GET /api/og/[id]", processes: ["MW.og.render"] },
  { id: "view.export", noun: "view", verb: "export", title: "Export JSON", help: "Download the Graph JSON, with the Brief when one exists", surfaces: ["palette", "shortcut"], shortcut: "e", route: "/abs/[id]", endpoint: "GET /api/graph/[id]", processes: ["MW.graph.build"], returns: "Graph" },
  // ---- app ----
  { id: "app.theme", noun: "app", verb: "theme", title: "Toggle light / dark", help: "Switch theme", surfaces: ["palette", "shortcut"], shortcut: "t", endpoint: "none", processes: [] },
  { id: "app.palette", noun: "app", verb: "palette", title: "Command palette", help: "Open ⌘K", surfaces: ["shortcut"], shortcut: "⌘K", endpoint: "none", processes: [] },
  { id: "app.home", noun: "app", verb: "home", title: "Go to landing", help: "Back to the paste box and seeds", surfaces: ["palette"], route: "/", endpoint: "none", processes: [] },
  { id: "app.about", noun: "app", verb: "about", title: "About: method and limits", help: "How Lineage works", surfaces: ["palette"], route: "/about", endpoint: "none", processes: [] },
  { id: "app.publish", noun: "app", verb: "publish", title: "Post your paper (guide)", help: "Where to post a paper, arXiv endorsement, a metadata checker and the next cutoff", surfaces: ["palette"], route: "/publish", endpoint: "none", processes: ["FE.publish.render", "FE.publish.check", "FE.publish.cutoff"] },
];

export const cliCommands = commands.filter((c) => c.surfaces.includes("cli"));
/** MCP tools: one per command, named <noun>_<verb>. */
export const mcpCommands = commands.filter((c) => c.surfaces.includes("mcp"));
export const mcpToolName = (c: Command) => `${c.noun}_${c.verb}`;
export const paletteCommands = commands.filter((c) => c.surfaces.includes("palette"));
export const byId = (id: string) => {
  const c = commands.find((x) => x.id === id);
  if (!c) throw new Error(`Unknown command ${id}`);
  return c;
};
export const shortcutOf = (id: string) => byId(id).shortcut;
