import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { byId, mcpToolName } from "@/commands";
import { fetchTimeline, isAuthorId, OpenAlexError, searchAuthors } from "@/lib/authors";
import type { AuthorTimeline } from "@/lib/schema";
import { serveGraph } from "@/lib/serve-graph";
import { SITE } from "@/lib/site";
import { paperText, paperViewModel, type PaperTab } from "@/mcp/paper";
import { VIEW_URI, viewHtml } from "@/mcp/view";

export const maxDuration = 30;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
const fail = (text: string) => ({ isError: true, content: [{ type: "text" as const, text }] });
const arxivArg = z.object({ arxivId: z.string().min(4).max(200).describe("arXiv id (1706.03762) or an arxiv.org / lineage-graph URL") });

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
          async ({ arxivId }) => {
            const r = await serveGraph(arxivId.trim(), null, `mcp.${mcpToolName(c)}`);
            if (!r.ok) return fail(`${r.error.message}${r.error.retryAfter ? ` Retry in ${r.error.retryAfter}s.` : ""}`);
            return { content: [{ type: "text", text: paperText(r.graph, tab) }], structuredContent: { ...paperViewModel(r.graph, tab) } };
          },
        );
      };
      paperTool("paper.map", "graph");
      paperTool("paper.blame", "blame");
      paperTool("paper.stakes", "stakes");

      // ---- author_search ----
      const search = byId("author.search");
      server.registerTool(
        mcpToolName(search),
        { title: search.title, description: `${search.help}. Returns OpenAlex author ids for author_timeline.`, inputSchema: z.object({ name: z.string().min(3).max(120).describe("Full name as it appears on papers") }), annotations: READ_ONLY },
        async ({ name }) => {
          try {
            const { candidates } = await searchAuthors(name.trim());
            if (!candidates.length) return { content: [{ type: "text", text: `No OpenAlex author matches "${name}".` }], structuredContent: { candidates } };
            const text = candidates.map((a) => `${a.id}  ${a.name}${a.institution ? `, ${a.institution}` : ""} · ${a.works} works · cited ${a.citedBy}${a.orcid ? ` · ORCID ${a.orcid}` : ""}`).join("\n");
            return { content: [{ type: "text", text }], structuredContent: { candidates } };
          } catch (e) {
            return fail(e instanceof OpenAlexError ? `OpenAlex is not answering right now (${e.kind}).` : "OpenAlex is not answering right now.");
          }
        },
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
        async ({ author, arxivOnly }) => {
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
        },
      );

      // ---- the view (MCP Apps ui:// resource) ----
      registerAppResource(server, "Lineage graph view", VIEW_URI, { mimeType: RESOURCE_MIME_TYPE, description: "Interactive lineage graph, blame and stakes" }, async () => ({
        contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: viewHtml(origin), _meta: { ui: { csp: { resourceDomains: [origin] }, prefersBorder: false } } }],
      }));
    },
    { serverInfo: { name: "lineage", version: "1.0.0" }, instructions: "Lineage draws an arXiv paper's references as git-style idea branches. Use paper_map for the graph, paper_blame for the people, paper_stakes for each branch's share; author_search then author_timeline for a researcher's works. Every number is a rule (points = 1 + 2·influential + 1·methodology), no model guesses." },
  )(req);
};

export { handler as GET, handler as POST, handler as DELETE };
