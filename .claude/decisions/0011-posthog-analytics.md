# 0011 — Product analytics in PostHog (2026-12-06)

**Status:** accepted

## Context
The Product Hunt launch (2026-12-05) brought real traffic, but Vercel Analytics only shows page views. We need to know which functions people use (graph, blame, stakes, merges, checkout, author timelines, repo maps, the new /publish guide) and how much the MCP server is used by agents.

## Decision
- **One PostHog project, shared:** project 199170 already holds the owner's other apps. Every Lineage event carries `app=lineage` (a client super-property; set explicitly on server events). Filter on it.
- **Events are a typed map** (`src/lib/analytics.ts`, `src/lib/analytics-server.ts`): an unknown event or a missing property does not compile. `command_run` fires at the single dispatch point in `Providers` (`ctx.run`), so every registry command run from a button, the palette or a shortcut is counted without touching each call site.
- **MCP tool calls are server events**, personless (`$process_person_profile: false`) with a fresh distinct id per call: agents have no identity, and one shared id would pool all of them into one fake person. They are sent with `after()`, so they add 0 ms to the tool call.
- **/ingest rewrite** to us.i.posthog.com so fewer events are lost to tracker blockers.
- **Optional:** no token → no-op (local, CI, e2e). Dev logs one console error naming the missing variable.

## Not done
- No `identify()`: Lineage has no accounts.
- Graph API cache hits never reach the function, so server-side graph events would undercount; `paper_viewed` is client-side instead.
- Lineage's domain is not added to the project's authorized URLs (needed only for the toolbar and heatmaps).
