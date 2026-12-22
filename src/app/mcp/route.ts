import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { byId, mcpToolName } from "@/commands";
import { fetchTimeline, isAuthorId, OpenAlexError, searchAuthors } from "@/lib/authors";
import { mergesText } from "@/lib/merges-text";
import { parseRepo, RepoError } from "@/lib/repo";
import { buildRepoPapers } from "@/lib/repo-papers";
import type { AuthorTimeline, RepoPapers } from "@/lib/schema";
import { serveGraph } from "@/lib/serve-graph";
import { SITE } from "@/lib/site";
import { paperText, paperViewModel, type PaperTab } from "@/mcp/paper";
import { VIEW_URI, viewHtml } from "@/mcp/view";
import { pathOfKey, sourceLabel } from "@/lib/parse";
import { serverTrack } from "@/lib/analytics-server";
import { readHighlights } from "@/lib/highlights";
import { ago, briefText, listBriefs, serveBrief } from "@/lib/brief/serve";

export const maxDuration = 120; // repo_map builds up to 8 graphs sequentially (BUDGET_MS 40 s); a first paper_brief is one model call (timeout 50 s) + fetching the text

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
const fail = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });
type ToolResult = { isError?: boolean; content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown> };
/** Wraps a tool handler so every call emits mcp_tool_called (tool, ok, ms) after the response. */
function tracked<A extends Record<string, unknown>>(tool: string, fn: (args: A) => Promise<ToolResult>, key?: (args: A) => string) {
  return async (args: A): Promise<ToolResult> => {
    const t0 = performance.now();
    const r = await fn(args).catch((e: unknown) => { serverTrack("mcp_tool_called", { tool, ok: false, ms: Math.round(performance.now() - t0), error: String(e).slice(0, 200) }); throw e; });
    serverTrack("mcp_tool_called", { tool, ok: !r.isError, ms: Math.round(performance.now() - t0), ...(key ? { paper_key: key(args) } : {}), ...(r.isError ? { error: r.content[0]?.text.slice(0, 200) } : {}) });
    return r;
  };
}
const arxivArg = z.object({ arxivId: z.string().min(4).max(200).describe("arXiv id (1706.03762), a DOI (10.1162/neco.1997.9.8.1735), a Semantic Scholar id (s2:<40 hex>), or an arxiv.org / doi.org / lineage-graph URL") });

function timelineText(t: AuthorTimeline, arxivOnly: boolean): string {
  const works = (arxivOnly ? t.works.filter((w) => w.arxivId) : t.works).slice(0, 60);
  const a = t.author;
  return [
    `${a.name}${a.institution ? `, ${a.institution}` : ""}${a.orcid ? ` (ORCID ${a.orcid})` : ""}: ${t.stats.works} works ${t.stats.firstYear ?? "?"}–${t.stats.lastYear ?? "?"}, ${t.stats.onArxiv} on arXiv, cited ${t.stats.citedBy} times.`,
    "",
    ...works.map((w) => `${w.year ?? "----"}  ${w.type.padEnd(10)} ${w.title}${w.arxivId ? `  [arXiv ${w.arxivId} → paper_map]` : ""}`),
    t.meta.truncated || works.length < (arxivOnly ? t.stats.onArxiv : t.stats.works) ? `… more at ${SITE.url}/author/${a.id}` : `Timeline: ${SITE.url}/author/${a.id}`,
  ].join("\n");
}

function repoText(r: RepoPapers): string {
  const lines = [`${r.repo.fullName}${r.repo.stars !== null ? ` (★ ${r.repo.stars})` : ""}${r.repo.description ? `: ${r.repo.description}` : ""}`, ""];
  if (!r.papers.length) lines.push(`This repo cites no arXiv papers (${r.filesRead} doc files read).`);
  for (const p of r.papers) {
    if (p.status !== "ok") { lines.push(`${p.arxivId}  ${p.message ?? p.status} (cited in ${p.foundIn})`); continue; }
    lines.push(`${p.arxivId}  ${p.title} (${p.year ?? "?"}), ${p.refs} refs, cited in ${p.foundIn}  [→ paper_map]`, `    branches: ${p.branches.map((b) => `${b.name} ${(b.stake * 100).toFixed(0)}%`).join(", ") || "none named"}`);
  }
  if (r.dois.length) lines.push("", `${r.dois.length} DOI(s) not on arXiv, not mapped: ${r.dois.slice(0, 5).join(", ")}${r.dois.length > 5 ? " …" : ""}`);
  for (const w of r.warnings) lines.push(`Note: ${w}`);
  lines.push("", `Page: ${SITE.url}/repo/${r.repo.fullName}`);
  return lines.join("\n");
}

const handler = (req: Request) => {
  const origin = new URL(req.url).origin;
  return createMcpHandler(
    (server) => {
      // ---- paper_map / paper_blame / paper_stakes: one view, three opening tabs ----
      const paperTool = (id: string, tab: PaperTab) => {
        const c = byId(id);
        registerAppTool(
          server,
          mcpToolName(c),
          {
            title: c.title,
            description: `${c.help}. Renders an interactive Lineage graph inline (tabs: log --graph, blame, stakes; click a paper to open its own lineage). Data: Semantic Scholar, OpenAlex fallback.`,
            inputSchema: arxivArg,
            annotations: READ_ONLY,
            _meta: { ui: { resourceUri: VIEW_URI } },
          },
          tracked(mcpToolName(c), async ({ arxivId }: { arxivId: string }) => {
            const r = await serveGraph(arxivId.trim(), null, `mcp.${mcpToolName(c)}`);
            if (!r.ok) return fail(`${r.error.message}${r.error.retryAfter ? ` Retry in ${r.error.retryAfter}s.` : ""}`);
            return { content: [{ type: "text", text: paperText(r.graph, tab) }], structuredContent: { ...paperViewModel(r.graph, tab) } };
          }, (a) => a.arxivId.trim()),
        );
      };
      paperTool("paper.map", "graph");
      paperTool("paper.blame", "blame");
      paperTool("paper.stakes", "stakes");

      // ---- paper_brief (ADR 0014): text for the model, the Brief as structured content ----
      const br = byId("paper.brief");
      server.registerTool(
        mcpToolName(br),
        { title: br.title, description: `${br.help}. Written once per paper by a model from its full text (arXiv, medRxiv, bioRxiv or PubMed Central; the abstract when no full text is open) and stored; every number in the findings is checked against the paper, and dollars are a labeled illustration with its assumptions.`, inputSchema: arxivArg, annotations: READ_ONLY },
        tracked(mcpToolName(br), async ({ arxivId }: { arxivId: string }) => {
          const r = await serveBrief(arxivId.trim());
          if (!r.ok) return fail(`${r.error.message}${r.error.retryAfter ? ` Retry in ${r.error.retryAfter}s.` : ""}`);
          return { content: [{ type: "text", text: briefText(r.brief, `${SITE.url}${pathOfKey(r.brief.key)}?tab=brief`) }], structuredContent: { ...r.brief } };
        }, (a) => a.arxivId.trim()),
      );

      // ---- briefs_list (ADR 0014 B11) ----
      const bl = byId("briefs.list");
      server.registerTool(
        mcpToolName(bl),
        { title: bl.title, description: `${bl.help}. Each row links to the full brief; use paper_brief for one paper's Bottom line.`, inputSchema: z.object({ limit: z.number().int().min(1).max(500).optional().describe("How many, newest first (default 50)") }), annotations: READ_ONLY },
        tracked(mcpToolName(bl), async ({ limit }: { limit?: number }) => {
          const { total, briefs } = await listBriefs(limit ?? 50);
          const text = total === 0 ? "No briefs yet." : [`${total} papers briefed, newest first:`, "", ...briefs.map((b) => `${b.key}  ${b.title} (${ago(b.generatedAt)})\n    ${b.purpose}\n    ${SITE.url}${pathOfKey(b.key)}?tab=brief`)].join("\n");
          return { content: [{ type: "text", text }], structuredContent: { total, briefs } };
        }),
      );

      // ---- paper_merges (issue #9): text only, the table is the answer ----
      const mg = byId("paper.merges");
      server.registerTool(
        mcpToolName(mg),
        { title: mg.title, description: `${mg.help}. Every number is a rule: a merge is an in-set citation that is not the parent link; the merge-base is the most recent reference both branches reach.`, inputSchema: arxivArg, annotations: READ_ONLY },
        tracked(mcpToolName(mg), async ({ arxivId }: { arxivId: string }) => {
          const r = await serveGraph(arxivId.trim(), null, `mcp.${mcpToolName(mg)}`);
          if (!r.ok) return fail(`${r.error.message}${r.error.retryAfter ? ` Retry in ${r.error.retryAfter}s.` : ""}`);
          const g = r.graph;
          return { content: [{ type: "text", text: [`${g.head.title} (${g.head.year ?? "?"}), ${sourceLabel(g.head)}`, "", ...mergesText(g), "", `Full view: ${SITE.url}${pathOfKey(g.head.key)} (press m for merge edges)`].join("\n") }], structuredContent: { convergence: g.convergence } };
        }, (a) => a.arxivId.trim()),
      );

      // ---- author_search ----
      const search = byId("author.search");
      server.registerTool(
        mcpToolName(search),
        { title: search.title, description: `${search.help}. Returns OpenAlex author ids for author_timeline.`, inputSchema: z.object({ name: z.string().min(3).max(120).describe("Full name as it appears on papers") }), annotations: READ_ONLY },
        tracked(mcpToolName(search), async ({ name }: { name: string }) => {
          try {
            const { candidates } = await searchAuthors(name.trim());
            if (!candidates.length) return { content: [{ type: "text", text: `No OpenAlex author matches "${name}".` }], structuredContent: { candidates } };
            const text = candidates.map((a) => `${a.id}  ${a.name}${a.institution ? `, ${a.institution}` : ""} · ${a.works} works · cited ${a.citedBy}${a.orcid ? ` · ORCID ${a.orcid}` : ""}`).join("\n");
            return { content: [{ type: "text", text }], structuredContent: { candidates } };
          } catch (e) {
            return fail(e instanceof OpenAlexError ? `OpenAlex is not answering right now (${e.kind}).` : "OpenAlex is not answering right now.");
          }
        }),
      );

      // ---- author_timeline ----
      const tl = byId("author.timeline");
      server.registerTool(
        mcpToolName(tl),
        {
          title: tl.title,
          description: `${tl.help}. Pass an OpenAlex author id from author_search (A…), or a full name with exactly one match.`,
          inputSchema: z.object({ author: z.string().min(2).max(120).describe("OpenAlex author id (A5103024730) or a full name"), arxivOnly: z.boolean().optional().describe("Only works with an arXiv id") }),
          annotations: READ_ONLY,
        },
        tracked(mcpToolName(tl), async ({ author, arxivOnly }: { author: string; arxivOnly?: boolean }) => {
          try {
            let id = author.trim().toUpperCase();
            if (!isAuthorId(id)) {
              const { candidates } = await searchAuthors(author.trim());
              if (candidates.length !== 1) {
                return { content: [{ type: "text", text: candidates.length ? `"${author}" matches ${candidates.length} people; call author_timeline with one id:\n${candidates.map((a) => `${a.id}  ${a.name}${a.institution ? `, ${a.institution}` : ""} · ${a.works} works`).join("\n")}` : `No OpenAlex author matches "${author}".` }], structuredContent: { candidates } };
              }
              id = candidates[0].id;
            }
            const { timeline } = await fetchTimeline(id);
            return { content: [{ type: "text", text: timelineText(timeline, !!arxivOnly) }], structuredContent: { ...timeline } };
          } catch (e) {
            if (e instanceof OpenAlexError && e.kind === "not_found") return fail("OpenAlex has no author with this id.");
            return fail("OpenAlex is not answering right now.");
          }
        }),
      );

      // ---- repo_map (ADR 0007) ----
      const repo = byId("repo.map");
      server.registerTool(
        mcpToolName(repo),
        {
          title: repo.title,
          description: `${repo.help}. Lists each paper with its largest idea branches; call paper_map on an arXiv id to see its full graph.`,
          inputSchema: z.object({ repo: z.string().min(3).max(300).describe("GitHub repo: owner/name or a github.com URL") }),
          annotations: READ_ONLY,
        },
        tracked(mcpToolName(repo), async ({ repo: raw }: { repo: string }) => {
          const ref = parseRepo(raw);
          if (!ref) return fail("Not a GitHub repository. Use owner/name, e.g. moov-io/watchman.");
          try {
            const r = await buildRepoPapers(ref, { svg: false, route: "mcp.repo_map" });
            return { content: [{ type: "text", text: repoText(r) }], structuredContent: { ...r } };
          } catch (e) {
            if (e instanceof RepoError && e.kind === "not_found") return fail(e.message);
            return fail("GitHub is not answering right now.");
          }
        }),
      );

      // ---- highlights_list (ADR 0013) ----
      const hl = byId("highlights.list");
      server.registerTool(
        mcpToolName(hl),
        { title: hl.title, description: `${hl.help}. Only lookups that opened a real paper, author or repo are counted. Returns ready-to-paste post text too.`, inputSchema: z.object({}), annotations: READ_ONLY },
        tracked(mcpToolName(hl), async () => {
          const h = await readHighlights();
          if (h.status === "unavailable") return fail(h.note);
          return { content: [{ type: "text", text: h.post || h.note }], structuredContent: { ...h } };
        }),
      );

      // ---- the view (MCP Apps ui:// resource) ----
      registerAppResource(server, "Lineage graph view", VIEW_URI, { mimeType: RESOURCE_MIME_TYPE, description: "Interactive lineage graph, blame and stakes" }, async () => ({
        contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: viewHtml(origin), _meta: { ui: { csp: { resourceDomains: [origin] }, prefersBorder: false } } }],
      }));
    },
    { serverInfo: { name: "lineage", version: "1.0.0" }, instructions: "Lineage draws an arXiv paper's references as git-style idea branches. Use paper_map for the graph, paper_blame for the people, paper_stakes for each branch's share; author_search then author_timeline for a researcher's works; repo_map for the papers a GitHub repo cites; highlights_list for what people looked up on Lineage this week. Every number is a rule (points = 1 + 2·influential + 1·methodology), no model guesses." },
  )(req);
};

export { handler as GET, handler as POST, handler as DELETE };
