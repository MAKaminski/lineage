# ADR 0006 — Remote MCP server with an in-chat MCP App view

Date: 2026-12-04 · Status: accepted · Asked for by Michael 2026-12-04 ("we should have MCP… graphs rendered within Claude Cowork desktop, within chat and not only as a separate artifact"), the day before the Product Hunt launch (2026-12-05 00:00 PT).

## Context
Product Hunt's launch form has an MCP field, and the listing showed none. Lineage's verbs already live in one registry (`src/commands.ts`) behind JSON routes, so an MCP surface is a new consumer of the same rules, not new logic. Claude's custom connectors take a remote MCP URL, and MCP Apps (`@modelcontextprotocol/ext-apps`) let a tool point at a `ui://` HTML resource the host renders inline in the conversation.

## Decision
| # | Decision | Why |
|---|---|---|
| M1 | **Serve MCP from the same Next.js app at `/mcp`** with `mcp-handler` (streamable HTTP, stateless, no auth) | One deploy, one domain, same Blob store and seeds; stateless fits Fluid Compute and needs no session store |
| M2 | **Tools come from the registry** (`surface: "mcp"`, name = `noun_verb`): `paper_map`, `paper_blame`, `paper_stakes`, `author_search`, `author_timeline`; all read-only | One verb list across CLI, ⌘K and MCP; a test fails if they drift |
| M3 | **Extract `serveGraph()`** from `/api/graph` and call it in-process from the MCP route | No HTTP hop to ourselves; seeds and stored papers return with 0 upstream calls, identical logging |
| M4 | **One MCP App view for the three paper tools**, opened on the matching tab; data = a ~21 KB `PaperViewModel` (pre-rendered SVG + blame + stakes), not the 47 KB `Graph` | Small tool results; the view needs no layout code, so no React/d3 in the iframe |
| M5 | **The model gets text, the view gets structure**: `content` = ASCII graph / ranked list, `structuredContent` = view model | Clients without MCP Apps (and the model itself) still get the facts |
| M6 | Load the App bridge from our own origin (`/mcp/app-with-deps.js`, CORS `*`), allowed by the resource CSP `resourceDomains` | No third-party CDN in the sandbox; version pinned to the installed package |
| M7 | Clicking an ancestor calls `paper_map` through the host (`tools/call`) and re-renders in place, with a back stack | Keeps the "checkout" walk inside the chat |

## Not done (rungs)
- E1: a `.dxt`/plugin bundle for one-click install (custom connector URL is enough today).
- E2: OAuth or per-user limits (read-only public data; ADR 0005 still applies).
- E3: an `author_timeline` view (text only for now).

## Verification
Unit tests (`src/app/mcp/route.test.ts`, `src/lib/svg.test.ts`), the official MCP client against `next start`, and a Playwright harness that implements the host side of the MCP Apps protocol. Not yet verified inside Claude Desktop/Cowork itself; check after deploy.

## Revisit when
The MCP Apps spec version changes (view pins protocol via the bridge package), or traffic on `/mcp` threatens the Semantic Scholar budget.
