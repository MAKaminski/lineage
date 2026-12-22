# Lineage — architecture

`git log --graph` for research papers. One serverless route builds a graph from Semantic Scholar, keeps the scrape in long storage (private Vercel Blob), the Vercel CDN caches the graph for a day, and three views render the same JSON. No database, no LLM on the request path, one service (Vercel) plus one free upstream API (Semantic Scholar), with OpenAlex as a fallback when Semantic Scholar has no references for a paper.

Decisions: [`.claude/decisions/0001-lineage-mvp-build.md`](.claude/decisions/0001-lineage-mvp-build.md), [`0002-long-storage.md`](.claude/decisions/0002-long-storage.md), [`0003-openalex-fallback.md`](.claude/decisions/0003-openalex-fallback.md), [`0004-author-timeline.md`](.claude/decisions/0004-author-timeline.md), [`0005-no-rate-limit-rule.md`](.claude/decisions/0005-no-rate-limit-rule.md). Process map: [`processes.yaml`](processes.yaml). Registry: [`src/commands.ts`](src/commands.ts). Tables marked *generated* come from `pnpm arch`; `pnpm arch --check` fails on drift.

## 1. Interface contract

### Launch & access
| Item | Value |
|---|---|
| Run locally | `pnpm i && pnpm dev` |
| Local URL | `http://localhost:3000` |
| Deployed URL | `https://lineage-graph.vercel.app` (Vercel team Kaminski, region iad1; `lineage.vercel.app` is taken) |
| Auth | None. Public, no accounts |
| First screen | `/`: paste box, URL-swap diff, bookmarklet, five seed papers as a commit log on `memory/` |
| CLI | `pnpm lineage <noun> <verb>` (Node ≥ 24, no build), `LINEAGE_API` overrides the host |

### Route map
| Route | Screen | Reached from | Auth | Data |
|---|---|---|---|---|
| `/` | Landing (hero, 46-second tour `#tour`, trending `#trending` (ADR 0013), seeds) | Direct, Show HN, ⌘K "Trending on Lineage" | None | ISR 1 h: `readHighlights()` (Blob `highlights/v1.json`) + `src/data/seeds.ts` (static); tour = YouTube `f6DvCg05rsU` behind a click-to-load poster (`TourVideo`; no YouTube request until play, so LCP is the local JPEG) |
| `/abs/[id]` | Paper view: `log --graph` | URL swap, paste box, seed row, checkout, ⌘K | None | Seeds: static props · others: `GET /api/graph/[id]` |
| `/abs/[id]?tab=blame` | Paper view: `blame` | Tab, key `2` | None | same payload |
| `/abs/[id]?tab=stakes` | Paper view: `stakes` | Tab, key `3` | None | same payload |
| `/paper/[s2Id]` | Paper view for a paper not on arXiv, by Semantic Scholar id (OPP-2.1); same screen and tabs as `/abs/[id]` | `Enter` / checkout on a non-arXiv commit, paste box, ⌘K, CLI `s2:` | None | `GET /api/graph/s2:[s2Id]` |
| `/doi/[...doi]` | Host swap for DOIs (`doi.org/10.x/y` → `/doi/10.x/y`); URL replaced with `/abs/[id]` or `/paper/[s2Id]` once resolved | URL swap, paste box, ⌘K, CLI `doi:` | None | `GET /api/graph/doi:[doi]` (+1 S2 call to resolve) |
| `/pdf/[id]` | 308 → `/abs/[id]` | URL swap on a PDF link | None | — |
| `/about` | Method, limits, CLI table | Footer, ⌘K | None | static |
| `/author?q=[name]` | Author search: candidate picker (one match → timeline) | Name typed in the command bar or ⌘K | None | `GET /api/author/search?q=` |
| `/author/[id]` | Author timeline: year strip + works by year; arXiv works link to `/abs/[id]` | Candidate picker, CLI | None | `GET /api/author/[id]` |
| `/repo/[owner]/[name]` | Repo lineage (ADR 0007): one card per arXiv paper the repo cites (graph thumbnail, top branches, link to `/abs/[id]`), DOI list, README badge snippet | `owner/name` or a github.com URL in the command bar or ⌘K, CLI | None | `GET /api/repo/[owner]/[name]` |
| `/api/repo/[owner]/[name]` | JSON `RepoPapers` | UI, CLI, MCP `repo_map` | None | GitHub (API ≤ 2 calls + raw files), then `serveGraph` per paper (≤ 8, sequential, 40 s budget) |
| `/api/highlights` | JSON `Highlights` (ADR 0013): top papers / authors / repos people looked up this week + `post` / `postShort` for posts on other platforms; CORS `*` | UI, CLI `highlights list`, MCP `highlights_list`, other sites | None | Blob `highlights/v1.json` only (1 h CDN + 1 d swr; unavailable 5 min) |
| `/api/cron/highlights` | Daily refresh job (Vercel Cron 06:00 UTC, Bearer `CRON_SECRET`) | Vercel Cron only | `CRON_SECRET` | PostHog Query API (3 fixed HogQL queries) → Blob |
| `/api/author/search` | JSON `AuthorCandidate[]` | UI, CLI | None | OpenAlex (1 call) |
| `/api/author/[id]` | JSON `AuthorTimeline` | UI, CLI | None | OpenAlex (2+ calls) |
| `/api/graph/[id]` | JSON `Graph` | UI, CLI | None | Blob long storage; on first view Semantic Scholar (2 calls), then saved |
| `/briefs` | Every paper that has a brief, newest first: title → brief tab, id, date, graph link, purpose (ADR 0014 B11) | Header + footer link, ⌘K "All briefs" | None | ISR 60 s: `listBriefs` (Blob `briefs/index.json`) |
| `/api/briefs` | JSON `{ total, briefs: BriefIndexEntry[] }` newest first, `?limit=`; CORS `*` | Home live strip (poll 30 s), MCP `briefs_list`, other sites | None | Blob `briefs/index.json` (30 s CDN + 5 min swr) |
| `/api/brief/[id]` | JSON `Brief` (ADR 0014): purpose, findings, dollars, metrics, flow, benefits, costs, tables | UI (every paper lookup), MCP `paper_brief`, Export JSON | None (cost bounded by `BRIEF_DAILY_USD`) | Blob `briefs/v1/{key}.json`; on first lookup arXiv HTML (1 call, abstract fallback), or for other papers Semantic Scholar + medRxiv / bioRxiv / PubMed Central XML (ADR 0016), + Vercel AI Gateway (OIDC, 1 Sonnet 5.5 call), then saved; CDN 30 d |
| `/api/og/[id]` | 1200×630 PNG share card | OG tags, ⌘K | None | `/api/graph/[id]` via CDN |
| `/mcp` | Remote MCP server (streamable HTTP, stateless): 9 tools (incl. `repo_map`, ADR 0007; `highlights_list`, ADR 0013; `paper_brief` and `briefs_list`, ADR 0014) + the `ui://lineage/paper.html` MCP App view (ADR 0006) | Claude custom connector, Claude Code, any MCP client | None | `serveGraph` (same path as `/api/graph`), OpenAlex for author tools |
| `/mcp/app-with-deps.js` | MCP Apps bridge (copied from `@modelcontextprotocol/ext-apps` at build, CORS `*`, 1 d cache) | The in-chat view | None | static |

States of `#trending` (ADR 0013): **ok** (papers list full width, authors + repos below), **partial** (only lists with items render), **empty** / **off** (one line: "Trending fills in once the daily job has run." / "Nothing reached 2 people this week yet."), **unavailable** (one muted line; rest of `/` unaffected). Server-rendered, so no loading state. Mockups from the running app in fixture mode: `docs/trending/` (ok desktop, ok mobile, off).

States per paper view: **loading** (clone log), **ready**, **partial** (banner: "N of M references resolved"; lanes-mode banner; untyped banner), **empty** (S2 404 → seed links), **error** (503 → "retrying in Ns", one auto-retry, then manual; bad id → inline message).

### CLI commands *(generated)*
<!-- gen:cli -->
| Command | Args / flags | Does | Returns (`--json`) | Exit codes | Calls |
|---|---|---|---|---|---|
| `lineage paper map` | `<paper>` `--all` `--json` | Build the lineage graph of an arXiv paper | Graph | 0 ok · 1 bad input · 2 upstream | `GET /api/graph/[id]` |
| `lineage paper blame` | `<paper>` `--top` `--json` | Rank the people this paper's lineage traces back to | Person[] | 0 ok · 1 bad input · 2 upstream | `GET /api/graph/[id]` |
| `lineage paper stakes` | `<paper>` `--json` | Share of influence by idea branch, with HHI | Branch[] | 0 ok · 1 bad input · 2 upstream | `GET /api/graph/[id]` |
| `lineage paper merges` | `<paper>` `--json` | Per branch pair, the most recent shared ancestor (merge-base), or independent at depth 1 | Convergence[] | 0 ok · 1 bad input · 2 upstream | `GET /api/graph/[id]` |
| `lineage paper checkout` | `<paper>` `--print` | Open a paper's lineage; in the UI, re-root on the selected commit | { url: string } | 0 ok · 1 bad input · 2 upstream | `GET /api/graph/[id]` |
| `lineage author search` | `<name>` `--json` | Find people by name (names are ambiguous; pick by institution or ORCID) | AuthorCandidate[] | 0 ok · 1 bad input · 2 upstream | `GET /api/author/search?q=` |
| `lineage author timeline` | `<authorId>` `--arxiv` `--json` | Every work of one author by year; arXiv papers link to their lineage | AuthorTimeline | 0 ok · 1 bad input · 2 upstream | `GET /api/author/[id]` |
| `lineage repo map` | `<repo>` `--json` | Find the arXiv papers a GitHub repo cites (README, CITATION.cff, docs) and map each one | RepoPapers | 0 ok · 1 bad input · 2 upstream | `GET /api/repo/[owner]/[name]` |
| `lineage seeds list` | `--json` | List the five pre-built demo graphs | Seed[] | 0 ok · 1 bad input · 2 upstream | `GET /seeds/index.json` |
| `lineage highlights list` | `--post` `--json` | This week's most looked-up papers, authors and repos (ranked by Tier 0 rules, refreshed daily) | Highlights | 0 ok · 1 bad input · 2 upstream | `GET /api/highlights` |
<!-- /gen:cli -->

### UI actions *(generated)*
<!-- gen:actions -->
| Action | Where | Shortcut | Calls | Feedback (≤ 100 ms) | Process |
|---|---|---|---|---|---|
| Map a paper (log --graph) | /abs/[id]?tab=graph | `1` | `GET /api/graph/[id]` | clone-log skeleton | FE.url.parse, MW.graph.build, FE.paper.render |
| blame — who the lineage traces back to | /abs/[id]?tab=blame | `2` | `GET /api/graph/[id]` | clone-log skeleton | MW.people.rank, FE.paper.render |
| stakes — cap table of ideas | /abs/[id]?tab=stakes | `3` | `GET /api/graph/[id]` | clone-log skeleton | MW.branch.assign, FE.paper.render |
| brief — purpose, findings, dollars | /abs/[id]?tab=brief | `4` | `GET /api/brief/[id]` | new tab / toast | MW.brief.serve, BE.brief.store, MW.brief.budget, MW.brief.extract, MW.brief.sources, AI.brief.write, MW.brief.validate, FE.brief.render |
| merges — where idea branches converge | /abs/[id]?tab=graph | ⌘K | `GET /api/graph/[id]` | clone-log skeleton | MW.merge.assign, MW.merge.base, FE.paper.render |
| Checkout (re-root on a paper) | /abs/[id] | `Enter` | `GET /api/graph/[id]` | clone-log skeleton | FE.url.parse, MW.graph.build, FE.paper.render |
| Find an author | /author?q=[name] | ⌘K | `GET /api/author/search?q=` | new tab / toast | FE.url.parse, MW.author.search |
| Author timeline | /author/[id] | ⌘K | `GET /api/author/[id]` | new tab / toast | MW.author.timeline, FE.author.render |
| Map a repo's papers | /repo/[owner]/[name] | ⌘K | `GET /api/repo/[owner]/[name]` | new tab / toast | FE.url.parse, MW.repo.papers, MW.graph.build, FE.repo.render |
| Seeds: the memory lineage | / | ⌘K | `GET /seeds/index.json` | new tab / toast | BE.seed.build |
| Trending on Lineage | /#trending | ⌘K | `GET /api/highlights` | new tab / toast | MW.highlights.read, FE.highlights.render |
| All briefs | /briefs | ⌘K | `GET /api/briefs` | new tab / toast | MW.briefs.list, BE.briefs.index, FE.briefs.render, FE.briefs.live |
| Replay history | /abs/[id] | `r` | `none` | instant (in payload) | FE.paper.render |
| Next commit | /abs/[id] | `j` | `none` | instant (in payload) | FE.paper.render |
| Previous commit | /abs/[id] | `k` | `none` | instant (in payload) | FE.paper.render |
| Open on arXiv / Semantic Scholar / OpenAlex | /abs/[id] | `o` | `external link` | new tab / toast | — |
| Cycle citation-type filter | /abs/[id] | `f` | `none` | instant (in payload) | FE.paper.render |
| Toggle merge edges | /abs/[id] | `m` | `none` | instant (in payload) | FE.paper.render |
| Copy ASCII graph | /abs/[id] | `a` | `none` | instant (in payload) | — |
| Copy share link | /abs/[id] | `s` | `none` | instant (in payload) | — |
| Open share card | /abs/[id] | ⌘K | `GET /api/og/[id]` | new tab / toast | MW.og.render |
| Export JSON | /abs/[id] | `e` | `GET /api/graph/[id]` | clone-log skeleton | MW.graph.build |
| Toggle light / dark | any | `t` | `none` | instant (in payload) | — |
| Command palette | any | `⌘K` | `none` | instant (in payload) | — |
| Go to landing | / | ⌘K | `none` | instant (in payload) | — |
| About: method and limits | /about | ⌘K | `none` | instant (in payload) | — |
| Post your paper (guide) | /publish | ⌘K | `none` | instant (in payload) | FE.publish.render, FE.publish.check, FE.publish.cutoff |
<!-- /gen:actions -->

### Screen flow + CLI command tree
```mermaid
flowchart TD
    start(["Launch: / (localhost:3000 or lineage-graph.vercel.app)"]) --> landing["/ Landing"]
    swap(["arxiv.org URL with host swapped"]) --> abs
    bm(["Bookmarklet on arxiv.org"]) --> abs
    pdf["/pdf/[id]"] -->|308 redirect| abs
    landing -->|Enter on pasted URL| abs["/abs/[id] log --graph"]
    landing -->|Enter on a name| asearch["/author?q= candidates"]
    landing -->|Enter on owner/repo or a github.com URL| repo["/repo/[owner]/[name] papers behind the code"]
    repo -->|click a paper card| abs
    asearch -->|one match or click| author["/author/[id] timeline"]
    author -->|click lineage on an arXiv work| abs
    landing -->|click seed row| abs
    landing -->|⌘K Trending on Lineage, or scroll| trending["/#trending this week"]
    trending -->|click paper row| abs
    trending -->|click author row| author
    trending -->|click repo row| repo
    landing -->|click watch the 46-second tour| tour["/#tour video (static MP4 + captions)"]
    abs -->|key 2 or click blame| blame["/abs/[id]?tab=blame"]
    abs -->|key 3 or click stakes| stakes["/abs/[id]?tab=stakes"]
    blame -->|key 1| abs
    stakes -->|key 1| abs
    abs -->|click commit| show["git show panel: citing sentence"]
    show -->|checkout or Enter| abs
    show -->|key o| ext(["arXiv / Semantic Scholar"])
    abs -->|⌘K| pal["Command palette"]
    abs -->|footer| about["/about"]
    cli(["lineage"]) --> paper["paper"]
    cli --> seedsn["seeds"]
    cli --> authorn["author"]
    cli --> repon["repo"]
    repon --> rmap["map"]
    authorn --> asrch["search"]
    authorn --> atl["timeline"]
    paper --> map["map"]
    paper --> blamec["blame"]
    paper --> stakesc["stakes"]
    paper --> co["checkout"]
    seedsn --> list["list"]
    cli --> highn["highlights"]
    highn --> hlist["list (--post, --json)"]
```

## 2. Systems architecture (five layers)

```mermaid
flowchart LR
    subgraph FE["Front-end"]
        ui["Web UI: Next.js 16 + d3-scale/d3-shape SVG [static pages, JS 207 KB gz]"]
        pal["⌘K palette: cmdk [lazy, 15 KB gz]"]
        cli["CLI lineage [Node 24 type-stripping, 77 ms start]"]
        reg["commands.ts registry"]
        view["MCP App view ui://lineage/paper.html [inline in Claude chat, ~8 KB HTML + 542 KB bridge]"]
    end
    subgraph MW["Middleware"]
        api["/api/graph/[id] [Node fn, Fluid, 25 s cap]"]
        og["/api/og/[id] [Node fn, next/og]"]
        aapi["/api/author/search + /api/author/[id] [Node fn, 1 d CDN]"]
        rapi["/api/repo/[owner]/[name] [Node fn, 60 s cap, 40 s build budget, 1 d CDN / 5 min partial]"]
        hapi["/api/highlights [Node fn, reads Blob only, 1 h CDN]"]
        cron["/api/cron/highlights [Vercel Cron daily, 60 s cap]"]
        mcp["/mcp MCP server [Node fn, mcp-handler, stateless, 60 s cap]"]
        fw["Vercel platform DDoS mitigation [automatic, free; no rate-limit rule, ADR 0005]"]
    end
    subgraph AI["Middleware — AI"]
        rules["Tier 0 rules: ref.classify, ref.recover match, branch.assign, merge.assign, merge.base, people.rank, timeline, sankey [<15 ms, $0]"]
        ollama["Tier 1 Ollama 8B Q4 [~5-6 GB], E5 offline only (not built)"]
    end
    subgraph BE["Back-end (no database)"]
        cdn["CDN cache: Graph JSON [1 d + 7 d swr]"]
        blob["Long storage: private Vercel Blob, RawBundle per paper [~27 KB gz, kept forever]"]
        seeds["public/seeds/*.json + src/data/seeds.ts [git, 10-24 KB gz each]"]
        fx["fixtures/min/*.json [git, test + seed source]"]
        hblob["Blob highlights/v1.json [~3 KB, overwritten daily]"]
    end
    subgraph IN["Infrastructure"]
        vercel["Vercel Hobby [1M invocations, 100 GB transfer]"]
        gh["GitHub Actions CI"]
    end
    ph[("PostHog Query API [project 199170, cron only, never on the request path]")]
    s2[("Semantic Scholar Graph API [keyless shared pool → 1 req/s key]")]
    oax[("OpenAlex API [keyed: reference fallback when S2 has 0 refs + author timelines]")]
    ghapi[("GitHub: api.github.com [60/h per IP keyless, 5,000/h with GITHUB_TOKEN] + raw.githubusercontent.com [no API limit]")]
    reg --> ui
    reg --> pal
    reg --> cli
    reg --> mcp
    mcp -->|serveGraph: seed → Blob → live| api
    mcp -->|author_* tools| oax
    mcp -->|resources/read| view
    view -->|tools/call paper_map on click| mcp
    ui --> fw --> cdn
    cli --> fw
    cdn -->|miss| api
    og -->|reads via CDN| cdn
    api -->|BE.bundle.store get / put| blob
    api -->|miss only| s2
    api -->|MW.oa.fetch, S2 returned 0 refs| oax
    ui --> aapi
    cli --> aapi
    aapi -->|MW.author.search / MW.author.timeline| oax
    ui --> rapi
    cli --> rapi
    rapi -->|MW.repo.papers: tree + doc files| ghapi
    rapi -->|serveGraph per cited paper| api
    mcp -->|repo_map| rapi
    api --> rules
    ui -->|ISR 1 h: MW.highlights.read| hblob
    hapi -->|MW.highlights.read| hblob
    cli --> hapi
    mcp -->|highlights_list| hblob
    cron -->|MW.highlights.query: 3 fixed HogQL| ph
    cron -->|MW.highlights.rank then put| hblob
    cron --> rules
    vercel --- cron
    api --> seeds
    ui --> seeds
    fx --> seeds
    ollama -.->|seeds:enrich, not built| seeds
    gh --> vercel
    vercel --- api
    vercel --- og
    vercel --- cdn
```

**Products and what they use**

| Product / feature | Components | Data it owns | Models / agents |
|---|---|---|---|
| Paper view (`log --graph`, `blame`, `stakes`) | `PaperView`, `GitGraph`, `Panels`, `layout.ts` | none (reads `Graph`) | none: Tier 0 rules |
| Briefs index + live strip (ADR 0014 B11–B12) | `/briefs`, `LiveBriefs` on `/`, `/api/briefs`, MCP `briefs_list` | Blob `briefs/index.json` (one row per brief, backfilled from `briefs/v1/` if missing) | none: Tier 0 rules |
| Brief (ADR 0014) | `brief` tab + Purpose strip (`BriefPanel`, `StandaloneBrief` when the graph is unavailable), `/api/brief`, `brief/serve.ts`, `extract.ts`, `sources.ts` (papers not on arXiv, ADR 0016), `write.ts`, `validate.ts`, `brief/store.ts`; MCP `paper_brief`; Export JSON carries it | Blob `briefs/v1/{id}.json` (Brief, kept forever) + `briefs/spend/{day}.json` (daily ledger) | **AI.brief.write: Sonnet 5.5 via Vercel AI Gateway (OIDC, no stored key), thinking off, 1 call per new paper, ≈ $0.044; capped at $1/day.** Extract, sources, budget and validate are Tier 0 rules around it |
| Graph build | `/api/graph`, `build.ts`, `s2.ts`, `openalex.ts` (reference fallback, full author names: ADR 0017), `store.ts`, `graph.ts` + rule steps | Blob `bundles/v1/{id}.json` (RawBundle); CDN-cached `Graph` | none |
| Seeds | `scripts/seeds-build.ts`, `fixtures-min.ts` | `public/seeds/*`, `fixtures/min/*` | none |
| Share card | `/api/og` | CDN-cached PNG | none |
| Author timeline (ADR 0004) | `/author`, `/author/[id]`, `AuthorView`, `AuthorLoader`, `authors.ts`, `/api/author/*` | none (CDN-cached `AuthorTimeline`, 1 d) | none: Tier 0 rules |
| Repo lineage (ADR 0007) | `/repo/[owner]/[name]`, `RepoLoader`, `repo.ts` (parse + scan), `repo-papers.ts` (shared by API and MCP), `/api/repo/*`, `svg.ts` | none (CDN-cached `RepoPapers`; each paper's bundle is in Blob via `serveGraph`) | none: Tier 0 regex + rules |
| Trending highlights (ADR 0013) | `/` `#trending` (`Trending`), `/api/highlights`, `/api/cron/highlights`, `highlights.ts`, `posthog-query.ts` | Blob `highlights/v1.json` (ranked payload); reads PostHog events `paper_viewed`, `author_timeline_viewed`, `repo_mapped` (owned by MW.analytics.track) | none: Tier 0 rules (score = people + rise vs last week) |
| CLI + palette | `bin/lineage.ts`, `Palette`, `Providers` | none | none |
| MCP server + in-chat view (ADR 0006) | `/mcp` route, `serve-graph.ts` (shared with `/api/graph`), `mcp/paper.ts` (view model + model text), `mcp/view.ts`, `svg.ts` | none (reads `Graph`) | none: Tier 0 rules. The host's model chooses the tool; Lineage runs no model |

**Pattern table (minimal and repetitive).** One data shape (`Graph`, zod) serves UI, CLI, OG and seeds. One fetch path (`/api/graph` through the CDN). One registry for every verb (CLI, ⌘K, MCP tools). One rendering pattern (SVG + CSS variables). Error responses share one `ApiError` shape and one cache policy table (D11).

## 3. Back-end ERD: the `Graph` JSON model (derived from `src/lib/schema.ts`; no database)

```mermaid
erDiagram
    HEAD ||--o{ NODE : "cites (one hop)"
    NODE |o--o{ NODE : "parent (builds on)"
    NODE ||--o{ MERGE : "source (cites)"
    NODE ||--o{ MERGE : "target (cited)"
    BRANCH ||--o{ CONVERGENCE : "pair a / b"
    NODE |o--o{ CONVERGENCE : "merge-base"
    BRANCH ||--o{ NODE : contains
    NODE ||--o{ AUTHORSHIP : has
    PERSON ||--o{ AUTHORSHIP : writes
    HEAD ||--o{ AUTHORSHIP : "has (listed apart)"
    HEAD {
        string s2PaperId PK
        string key "route + store key: arXiv id or s2:<hex>"
        string arxivId "null when not on arXiv"
        string title
        int year
        int referenceCount
    }
    NODE {
        string id PK "s2PaperId or unresolved:n"
        string arxivId
        string title
        int year
        string primary "methodology result background untyped"
        boolean influential
        string contexts "citing sentences, max 3"
        int points
        string branch FK
        string parent FK
        int lane
        string kind "notCitation (MW.ref.classify), duplicate (MW.ref.recover) or absent"
        string resolution "title-match (MW.ref.recover) or absent"
    }
    MERGE {
        string source FK
        string target FK
        boolean crossBranch
    }
    CONVERGENCE {
        string a FK
        string b FK
        string mergeBase FK "null = independent at depth 1"
        int shared
    }
    BRANCH {
        string id PK
        string name
        int points
        float stake
        string forkFrom FK
    }
    PERSON {
        string authorId PK
        string name
        int score
        float stake
        string math
        string branches "every branch scored on"
        string mergeBase FK "top two branches"
    }
    AUTHORSHIP {
        string paperId FK
        string authorId FK
        int position "first 10 credited"
    }
```

Storage, two tiers (ADR 0002). **Long storage**: one private Vercel Blob object per scraped paper, `bundles/v1/{key}.json` (key = arXiv id, or `s2:<hex>` for papers not on arXiv; OPP-2.1, no migration), holding the `RawBundle` (the two S2 responses, parsed; schema in `src/lib/schema.ts`), kept forever and re-derived into a `Graph` by the rules in ~5 ms, so a rule change never re-scrapes. Not saved: lanes-mode scrapes and zero-reference scrapes (S2 hasn't parsed the bibliography yet). **Cache**: CDN keyed by URL, 1 d + 7 d stale-while-revalidate, purged on every deploy. Seeds in git. Growth: ~27 KB gzip per new paper (1706.03762 measured 2026-12-01: 86 KB raw / 27 KB gzip, 41 refs) → 50 new papers/day ≈ 41 MB/month.

## 4. Sequence diagrams

### Map a paper (cold, warm, throttled)
```mermaid
sequenceDiagram
    autonumber
    actor U as Reader
    participant FE as Web UI (Next.js, static)
    participant CDN as Vercel CDN cache
    participant MW as /api/graph (Node fn)
    participant B as Blob long storage
    participant S2 as Semantic Scholar API
    participant OA as OpenAlex API
    participant R as AI none: Tier 0 rules
    U->>FE: open /abs/2310.06825 — FE.url.parse (p95 1ms)
    FE->>CDN: GET /api/graph/2310.06825 (p95 60ms on hit)
    alt cache hit
        CDN-->>FE: Graph JSON (cached 1d)
    else cache miss, paper stored
        CDN->>MW: MW.graph.build
        MW->>B: BE.bundle.store get (p95 TBD, est. 100ms)
        B-->>MW: RawBundle
        MW->>R: rules (p95 10ms), 0 S2 calls
        MW-->>CDN: Graph + s-maxage=86400
        CDN-->>FE: Graph JSON
    else cache miss, first view of paper
        CDN->>MW: MW.graph.build
        MW->>B: BE.bundle.store get → null
        MW->>S2: MW.s2.fetch references + contexts + intents (p95 1000ms)
        S2-->>MW: references page (limit 1000)
        MW->>S2: MW.s2.fetch paper/batch HEAD + refs → ref edges (p95 1000ms)
        S2-->>MW: HEAD metadata + references.paperId
        opt S2 returned 0 references (E3)
            MW->>OA: MW.oa.fetch work by arXiv DOI + refs in pages of 50 (p95 TBD, 721ms for 60 refs)
            OA-->>MW: referenced works + their references (untyped, refSource=openalex)
        end
        opt detached real works (MW.ref.recover, OPP-2.3.E1)
            MW->>OA: MW.ref.recover title.search per row, ≤ 10 parallel (est. 84ms each, 8s timeout)
            OA-->>MW: candidates → exact title, year ±1 only, else stays detached
        end
        MW->>R: ref.classify / branch.assign / merge.assign / merge.base / people.rank / timeline / sankey (p95 15ms)
        R-->>MW: branches, people, stakes, sankey
        MW->>B: BE.bundle.store put (only branches mode, refs > 0)
        MW-->>CDN: Graph + s-maxage=86400 (p95 2100ms total, budget 3500ms)
        CDN-->>FE: Graph JSON
    end
    FE-->>U: FE.paper.render log --graph / blame / stakes (INP 200ms)
    opt S2 throttles (429)
        S2-->>MW: 429 + Retry-After
        MW->>S2: retry x2, backoff 1s then 2s
        MW-->>FE: 503 + Retry-After, no-store
        FE-->>U: degraded: "retrying in Ns" (1 auto-retry) + seed links
    end
    opt batch call throttled only
        MW->>S2: GET paper HEAD (single)
        MW-->>CDN: Graph in lanes mode, s-maxage=300 (upgrades on next view)
    end
```

### Map a repo's papers (ADR 0007)
```mermaid
sequenceDiagram
    actor U as User / CLI / MCP client
    participant FE as /repo/[owner]/[name] (FE.repo.render)
    participant CDN as Vercel CDN
    participant API as /api/repo (MW.repo.papers)
    participant GH as GitHub API + raw
    participant G as serveGraph (MW.graph.build)
    participant R as Rules Tier 0 (regex, branch.assign)
    U->>FE: owner/name (FE.url.parse)
    FE->>CDN: GET /api/repo/o/n (warm p95 300ms)
    alt warm
        CDN-->>FE: RepoPapers (1 d)
    else cold
        CDN->>API: miss
        API->>GH: repo meta + git tree (2 calls, optional)
        API->>GH: ≤ 24 doc files from raw (parallel, 6 s timeout each)
        API->>R: regex arXiv ids + DOIs (<1ms, $0)
        loop each id, ≤ 8, sequential, until 40 s
            API->>G: serveGraph(id): seed → Blob → live S2 (~3 s new)
            G-->>API: Graph → summary + FE.paper.svg
        end
        API-->>CDN: RepoPapers (1 d, or 5 min if any card is error/skipped)
        CDN-->>FE: RepoPapers
    end
    Note over API,GH: GitHub API rate-limited → README + CITATION.cff only, with a warning banner
```

### Trending highlights (ADR 0013)

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Vercel Cron (06:00 UTC)
    participant Job as /api/cron/highlights
    participant PH as PostHog Query API
    participant Rules as rules (Tier 0 rank)
    participant Blob as Blob highlights/v1.json
    participant User as Visitor / CLI / MCP / other site
    participant CDN as CDN
    participant Page as / (ISR 1 h)
    participant API as /api/highlights
    Cron->>Job: GET, Bearer CRON_SECRET
    par 3 fixed queries, app = 'lineage'
        Job->>PH: HogQL paper_viewed (timeout 30 s, ms TBD)
        Job->>PH: HogQL author_timeline_viewed
        Job->>PH: HogQL repo_mapped
    end
    PH-->>Job: rows [key, label, cur_people, prev_people, cur_views]
    Job->>Rules: validate keys, floor ≥ 2 people, score, top 5 (p95 < 1 ms)
    Job->>Blob: put (previous payload kept if anything above failed)
    User->>CDN: GET / (p95 100 ms, HIT)
    CDN->>Page: miss (≤ 1/h): readHighlights
    Page->>Blob: get (est. ≤ 300 ms)
    User->>CDN: GET /api/highlights (p95 100 ms, HIT)
    CDN->>API: miss (≤ 1/h)
    API->>Blob: get (est. ≤ 300 ms)
    API-->>User: Highlights JSON (post, postShort)
```

### Brief: first lookup vs stored (ADR 0014)

```mermaid
sequenceDiagram
    autonumber
    participant User as Visitor / MCP client
    participant CDN as CDN
    participant API as /api/brief/[id] (MW.brief.serve)
    participant Blob as Blob briefs/
    participant Rules as rules (budget · extract · validate)
    participant arXiv as arxiv.org/html
    participant Open as S2 · medRxiv · bioRxiv · PMC (MW.brief.sources)
    participant AI as AI Gateway → Sonnet 5.5 (AI.brief.write, Tier 3)
    User->>CDN: GET /api/brief/2612.13142 (fired on every paper lookup)
    CDN-->>User: HIT → stored Brief (p95 100 ms, $0)
    CDN->>API: miss
    API->>Blob: get briefs/v1/{id}.json (BE.brief.store, est. ≤ 100 ms)
    Blob-->>API: Brief → 200, s-maxage 30 d
    API->>Blob: get briefs/spend/{day}.json (MW.brief.budget)
    API-->>User: 429 budget if spent + $0.10 > cap
    alt on arXiv
        API->>arXiv: GET /html/{id} (MW.brief.extract, timeout 12 s)
        arXiv-->>API: LaTeXML → PaperText ≤ 48K chars + tables
    else not on arXiv (ADR 0016)
        API->>Open: which paper, then its JATS XML or abstract (est. ≤ 2 s, timeout 12 s per call)
        Open-->>API: JATS → PaperText ≤ 48K chars + tables
    end
    API->>AI: write_brief forced tool call, Bearer OIDC, cached system prefix (timeout 50 s, est. 30–40 s, ≈ $0.044)
    AI-->>API: BriefDraft (zod)
    API->>Rules: MW.brief.validate: numbers must be printed in the paper (< 5 ms)
    API->>Blob: put Brief + add spend
    API-->>User: Brief
```

### Publish seeds
```mermaid
sequenceDiagram
    autonumber
    actor M as Michael
    participant SB as BE.seed.build (pnpm seeds:build)
    participant FX as fixtures/min (git)
    participant S2 as Semantic Scholar API
    participant R as AI none: Tier 0 rules
    participant CI as GitHub Actions + Vercel
    M->>SB: pnpm seeds:build [--live]
    alt default (offline)
        SB->>FX: read 5 trimmed bundles
    else --live (keyless OK)
        SB->>S2: 2 calls per seed, 6 retries x 3s
    end
    SB->>R: MW.graph.build rules (p95 10ms per seed)
    SB->>SB: assert title = seeds.yaml, Sankey conserves
    SB-->>M: public/seeds/*.json + src/data/seeds.ts (5/5 verified)
    M->>CI: git push main
    CI->>CI: seeds reproduce from fixtures (git diff --exit-code)
    CI-->>M: deployed, seed pages prerendered
```

### State: Graph, seed, paper view
```mermaid
stateDiagram-v2
    state "Graph (built)" as G {
        [*] --> requested : FE.url.parse
        requested --> fetched : MW.s2.fetch
        fetched --> built : MW.graph.build
        built --> stored : BE.bundle.store (put; refs > 0, branches)
        stored --> cached : MW.graph.build (rules from store, 0 S2 calls)
        built --> cached : MW.graph.build (s-maxage)
        cached --> stale : CDN TTL expiry
        stale --> cached : MW.graph.build (revalidate)
        fetched --> lanes : MW.s2.fetch (batch 429)
        lanes --> cached : MW.graph.build (next view after 300 s)
        fetched --> failed : MW.s2.fetch (429 after retries)
    }
    state "Seed graph" as S {
        [*] --> draft : BE.seed.build
        draft --> sbuilt : BE.seed.build
        sbuilt --> verified : BE.seed.build (title match)
        verified --> published : CI deploy
    }
    state "Paper view (UI)" as V {
        [*] --> loading : FE.url.parse
        loading --> ready : FE.paper.render
        loading --> partial : FE.paper.render (unresolved or lanes)
        loading --> empty : FE.paper.render (404)
        loading --> error : FE.paper.render (503)
        error --> loading : FE.url.parse (retry)
    }
```

## 5. Process directory *(generated from processes.yaml)*
<!-- gen:processes -->
| Process | Layer | Status | Trigger | Output | Budget | Code |
|---|---|---|---|---|---|---|
| FE.url.parse | front-end | mvp | paste-box submit, command bar, CLI arg, or /abs/[id], /paper/[s2Id], /doi/[...doi] load | PaperRef {kind: arxiv\|doi\|s2, id, key, path}: key = arXiv id, s2:<hex> or doi:<doi> → /abs/[id], /paper/[s2Id], /doi/[...doi]; else owner/name or github.com URL (parseRepo) → /repo/[owner]/[name]; else a name → /author?q= | < 1 ms, $0 | `src/lib/parse.ts` |
| FE.paper.render | front-end | mvp | Graph payload received | SVG views; UI state loading → ready \| partial \| empty \| error | INP ≤ 200 ms, LCP ≤ 2.5 s, $0 | `src/components/PaperView.tsx` |
| FE.paper.svg | front-end | mvp | an MCP paper_* tool builds its view model | SVG string (~10 KB) inside PaperViewModel.svg | < 5 ms, $0 | `src/lib/svg.ts` |
| FE.paper.view | front-end | mvp | Claude (or any MCP Apps host) renders the ui://lineage/paper.html resource for a paper_* tool result | inline view; states loading → ready \| error (tool isError text) | first paint after tool result ≤ 200 ms (bridge cached 1 d), $0 | `src/mcp/view.ts` |
| MW.mcp.serve | middleware | mvp | POST /mcp (MCP streamable HTTP, stateless) | CallToolResult {content: text, structuredContent} or {isError, text} | seed/stored paper p95 ≤ 300 ms; first scrape ≤ 6 s; $0 | `src/app/mcp/route.ts` |
| FE.repo.render | front-end | mvp | /repo/[owner]/[name] load (command bar or ⌘K given owner/name or a github.com URL) | page; states loading (clone log + seconds) → ready \| partial (paper error/skipped cards, warning banner) \| empty (no arXiv ids) \| error (404 / retry) | warm (CDN) LCP ≤ 2.5 s; cold = MW.repo.papers time; $0 | `src/components/RepoLoader.tsx` |
| FE.author.render | front-end | mvp | AuthorTimeline payload received | /author/[id] view; states loading → ready \| error (retry); /author?q= candidate picker | INP ≤ 200 ms, $0 | `src/components/AuthorView.tsx` |
| FE.publish.render | front-end | mvp | /publish load, footer link, or the ⌘K command app.publish | /publish view; ticks persisted only in this browser; publish_* events via MW.analytics.track | INP ≤ 200 ms, $0 | `src/components/PublishGuide.tsx` |
| FE.publish.check | front-end | mvp | typing in the metadata box on /publish | Finding[] {field, level: error\|warn\|ok, msg}, errors first | < 1 ms, $0 | `src/lib/publish.ts` |
| FE.publish.cutoff | front-end | mvp | /publish mount, then every 30 s | Cutoff {cutoff: Date, announce: Date} | < 1 ms, $0 | `src/lib/publish.ts` |
| BE.seed.build | back-end | mvp | pnpm seeds:build (manual, local) | public/seeds/{id}.json + index.json; draft → built → verified → published | ≤ 60 s total, $0 | `scripts/seeds-build.ts` |
| BE.bundle.store | back-end | mvp | called by MW.graph.build (get before any S2 call; put after a first scrape) | RawBundle (with fetchedAt) \| null; state: absent → stored → stale (past its MW.s2.freshness window) → re-scraped | get TBD — measure with log store_ms (est. ≤ 100 ms); 27 KB gzip per paper (1706.03762), $0 at expected volume | `src/lib/store.ts` |
| MW.graph.build | middleware | mvp | GET /api/graph/[id] cache miss | Graph + Cache-Control | p95 3,500 ms cold (keyed), ≤ 25 s hard cap, $0 | `src/lib/build.ts` |
| MW.s2.fetch | middleware | mvp | called by MW.graph.build | JSON | 8 s timeout per call, $0 | `src/lib/s2.ts` |
| MW.oa.fetch | middleware | mvp | called by MW.graph.build when MW.s2.fetch returns 0 references | RawReference[] + refEdges, refSource=openalex; or null when OpenAlex has none | 8 s timeout per call; 3 calls / 721 ms for 60 refs (live 2026-12-02), $0 | `src/lib/openalex.ts` |
| MW.repo.papers | middleware | mvp | GET /api/repo/[owner]/[name] · MCP repo_map {repo} · lineage repo map <owner/name> | RepoPapers {repo, papers[], arxivIdsFound, dois[], filesRead, warnings[]}; CDN 1 d, or 5 min when partial | warm ≤ 300 ms (CDN); cold ≈ 0.5 s scan + ~3 s per unstored paper, capped at 40 s; GitHub API 2 calls per cold repo (60/h unauthenticated per IP, 5,000/h with GITHUB_TOKEN); $0 | `src/lib/repo.ts, src/lib/repo-papers.ts` |
| MW.author.search | middleware | mvp | GET /api/author/search?q= (command bar or ⌘K with a name; lineage author search) | AuthorCandidate[] (one match → UI goes straight to the timeline) | 1 call, ≤ 1,000 ms, $0 (keyed OpenAlex) | `src/lib/authors.ts` |
| MW.author.timeline | middleware | mvp | GET /api/author/[id] (/author/[id]; lineage author timeline) | AuthorTimeline (newest first; totals tie: Σ years.count = stats.works) | 2 calls, 279 ms live for 11 works (local, 2026-12-03), $0 | `src/lib/authors.ts` |
| MW.ref.classify | middleware | mvp | called by MW.graph.build (inside toNodes) | Node.kind = notCitation, points 0, year null; meta.skipped {notCitation, pointsRemoved}; stats.refs counts citations only | < 1 ms, $0 | `src/lib/classify.ts` |
| MW.ref.recover | middleware | mvp | called by MW.graph.build (fetchBundle) on the first scrape of a paper whose references came from S2; never on a stored bundle | RawReference.resolution (title-match \| duplicate) + duplicateOf, stored in the bundle → Node.resolution = title-match (resolved, counted) or Node.kind = duplicate (points 0, folded); meta.recovered, meta.skipped.duplicate; Sankey listed → duplicate | 0 calls when nothing is detached; else 1–2 calls per row, parallel, 8 s timeout, ≤ 10 rows; recorded 28 calls / 2,349 ms (≈ 84 ms each, 2026-12-05); first scrape only; $0 | `src/lib/recover.ts` |
| MW.author.names | middleware | mvp | MW.graph.build, when a head author's first name is only an initial; once for a stored bundle that was never checked | RawBundle.paper.authors with full names + namesAt, stored in the bundle | 1 call, 8 s timeout, once per paper, $0 | `src/lib/openalex.ts` |
| MW.branch.assign | middleware | mvp | called by MW.graph.build | branch, parent, lane per node; Branch[] with stakes and kind (chain \| topic) | < 10 ms, $0 | `src/lib/branch.ts` |
| MW.merge.assign | middleware | mvp | called by MW.graph.build after MW.branch.assign | Graph.merges[] | < 5 ms, $0; payload +1.3–2.2 KB gzip per seed | `src/lib/merge.ts` |
| MW.merge.base | middleware | mvp | called by MW.graph.build after MW.merge.assign | Graph.convergence[] {a, b, mergeBase\|null, shared} | < 5 ms, $0 | `src/lib/merge.ts` |
| MW.people.rank | middleware | mvp | called by MW.graph.build | Person[] with score, stake, math string, branches[] and mergeBase | < 5 ms, $0 | `src/lib/rank.ts` |
| MW.timeline.bucket | middleware | mvp | called by MW.graph.build | TimelineBucket[] | < 5 ms, $0 | `src/lib/timeline.ts` |
| MW.sankey.build | middleware | mvp | called by MW.graph.build | SankeyEdge[]; gap vs referenceCount in meta | < 5 ms, $0 | `src/lib/sankey.ts` |
| MW.og.render | middleware | mvp | GET /api/og/[id] | PNG 1200×630, s-maxage 30 d | ≤ 1.5 s, $0 | `src/app/api/og/[id]/route.tsx` |
| AI.edge.classify | middleware-ai | deferred | pnpm seeds:enrich | edge.fineType + confidence | Ollama 8B Q4, TBD s/edge, $0 | — |
| AI.lineage.narrate | middleware-ai | deferred | after AI.edge.classify | seed.narration | ~10 s/seed, $0 | — |
| IN.analytics.init | infrastructure | mvp | every page load (Next.js instrumentation-client.ts, before hydration) | posthog-js loaded; autocaptured $pageview, $exception | posthog-js loaded async; 0 ms on the user path, $0 at current volume (PostHog free tier) | `instrumentation-client.ts` |
| MW.analytics.track | middleware | mvp | client: FE.paper.render, PaperLoader failure, every registry command run, FE.author.render, FE.repo.render, FE.publish.render; server: every MCP tool call | PostHog events: paper_viewed, paper_load_failed, command_run, author_timeline_viewed, repo_mapped, publish_step_toggled, publish_venue_selected, publish_copied, publish_lineage_opened, mcp_tool_called | 0 ms added to responses, $0 | `src/lib/analytics.ts` |
| MW.highlights.refresh | middleware | mvp | Vercel Cron, daily 06:00 UTC → GET /api/cron/highlights (Bearer CRON_SECRET) | highlights/v1.json overwritten; log highlights_refreshed {status, counts, query_ms} | ≤ 60 s (maxDuration), 1 run/day, $0 | `src/app/api/cron/highlights/route.ts` |
| MW.highlights.query | middleware | mvp | MW.highlights.refresh | Row[] = [key, label, cur_people, prev_people, cur_views] | 30 s timeout, no retry (next day is the retry), $0 | `src/lib/posthog-query.ts` |
| MW.highlights.rank | middleware | mvp | MW.highlights.refresh, or HIGHLIGHTS_SOURCE=fixture | Highlights (zod) incl. post and postShort (≤ 280 chars) | < 1 ms, $0 | `src/lib/highlights.ts` |
| BE.highlights.store | back-end | mvp | MW.highlights.refresh (put), MW.highlights.read (get) | stored payload (~3 KB) | 1 put/day, ≤ 24 gets/day (ISR + API cache), $0 | `src/lib/highlights.ts` |
| MW.highlights.read | middleware | mvp | / render (ISR 1 h), GET /api/highlights, CLI highlights list, MCP highlights_list | Highlights; API cached s-maxage=3600 swr=86400 (unavailable: 300) | warm (CDN) ≤ 50 ms; miss = 1 Blob get, est. ≤ 300 ms; $0 | `src/app/api/highlights/route.ts` |
| FE.highlights.render | front-end | mvp | / render | #trending section on / | server-rendered, 0 KB client JS, $0 | `src/components/Trending.tsx` |
| MW.brief.serve | middleware | mvp | GET /api/brief/[id] (every paper lookup fires it), paper_brief MCP tool | Brief (CDN s-maxage 30 d) \| BriefError {kind: bad_id\|no_text\|not_found\|budget\|not_configured\|upstream}; state: absent → written (stored forever) | stored: p95 TBD — measure with route logs (est. ≤ 150 ms, $0) · first lookup: arXiv fetch ≤ 2 s + Sonnet est. 30–40 s, ≈ $0.044 | `src/lib/brief/serve.ts` |
| BE.brief.store | back-end | mvp | called by MW.brief.serve and MW.brief.budget | Brief \| null; Spend {usd, n}; state: absent → stored (kept forever) | ≈ 6–15 KB per brief; $0 at expected volume | `src/lib/brief/store.ts` |
| MW.brief.budget | middleware | mvp | before any model call in MW.brief.serve | go \| 429 budget | < 100 ms, $0 | `src/lib/brief/serve.ts` |
| MW.brief.extract | middleware | mvp | MW.brief.serve on a miss | PaperText {title, source: arxiv-html\|arxiv-abstract, text, tables} | fetch ≤ 2 s (timeout 12 s), parse < 50 ms, $0 | `src/lib/brief/extract.ts` |
| MW.brief.sources | middleware | mvp | MW.brief.serve on a miss, for a paper that is not on arXiv | PaperText {title, source: full-text\|abstract, sourceName, text, tables, retryText?} | measured locally 2026-12-22: 0.6 s for each of 3 papers (lookup + text); timeouts 10–12 s per call; $0 | `src/lib/brief/sources.ts` |
| AI.brief.write | middleware-ai | mvp | MW.brief.serve after extract and budget | BriefDraft (zod-validated tool input) + usage {input, output, cacheRead, cacheWrite, usd} | ≈ 12K in × $2/M + 2K out × $10/M ≈ $0.044 per new paper (Gateway rates); TTFT TBD — measure; e2e est. 30–40 s | `src/lib/brief/write.ts` |
| MW.brief.validate | middleware | mvp | after AI.brief.write | BriefDraft (metrics filtered) + unverified: string[] | < 5 ms, $0 | `src/lib/brief/validate.ts` |
| FE.brief.render | front-end | mvp | paper page load (fetch fires on every lookup) · brief tab (4) · Purpose strip click | UI states loading → ready \| partial \| budget \| error | INP ≤ 200 ms, $0 | `src/components/BriefPanel.tsx` |
| BE.briefs.index | back-end | mvp | MW.brief.serve after a new brief is stored (addToIndex); MW.briefs.list (read) | BriefIndexEntry[]; state: absent → backfilled → appended | ≈ 400 B per brief; 1 Blob get per CDN miss (≤ 2/min with 30 s cache); $0 | `src/lib/brief/store.ts` |
| MW.briefs.list | middleware | mvp | GET /api/briefs?limit=, /briefs render (ISR 60 s), / render (ISR 1 h), briefs_list MCP tool | { total, briefs: BriefIndexEntry[] } (CDN s-maxage 30 s, swr 300 s, CORS *) | warm ≤ 50 ms (CDN); miss = 1 Blob get, est. ≤ 300 ms; $0 | `src/lib/brief/serve.ts` |
| FE.briefs.render | front-end | mvp | /briefs (header + footer link, ⌘K 'All briefs') | server-rendered page, 0 KB extra client JS; states: ok \| empty ('Nothing yet') | ISR 60 s; LCP ≤ 2.5 s, $0 | `src/app/briefs/page.tsx` |
| FE.briefs.live | front-end | mvp | / load; then every 30 s (poll) and every 15 s (age tick) | #live strip on /; states: ok \| empty ('Paste an arXiv link above and yours is first') | 1 request / 30 s / open tab, CDN-served; $0 | `src/components/LiveBriefs.tsx` |
| MW.s2.freshness | middleware | mvp | MW.graph.build, before any S2 call | go (scrape) \| serve stored \| 404 from memo | < 1 ms, $0; S2 calls per paper ≤ 2 per 90 days when complete | `src/lib/freshness.ts` |
| BE.s2.memo | back-end | mvp | MW.graph.build after a DOI lookup or a not-found answer | Memo \| null; state: absent → remembered → stale | ≤ 200 B each, 1 Blob get on a CDN miss; $0 | `src/lib/store.ts` |
<!-- /gen:processes -->

## 6. Operating envelope

Actuals measured 2026-11-28. Front-end rows: local production build (`next build && next start`). Middleware/infra rows marked *live*: `pnpm measure` against https://lineage-graph.vercel.app plus function logs, **without an S2 key** (shared pool). Keyed rows stay TBD until `S2_API_KEY` is set.

| # | Layer | Component | Metric | Target | Est. | Actual (2026-11-28) | Δ | Measured with |
|---|---|---|---|---|---|---|---|---|
| 1 | Front-end | Paper view | Lighthouse LCP / TBT / CLS, mobile (simulated slow 4G) | ≤ 2.5 s / ≤ 200 ms / ≤ 0.1 | 1.8 s / — / 0.02 | 2.8 s / 0 ms / 0 | LCP +0.3 s ✗ | Lighthouse 12 |
| 2 | Front-end | Paper view | Lighthouse LCP / TBT / CLS, desktop | same | — | 0.6 s / 0 ms / 0 (perf 100) | ✓ | Lighthouse 12 `--preset=desktop` |
| 3 | Front-end | Landing | Lighthouse LCP mobile / perf | ≤ 2.5 s | — | 2.4 s / 98 | ✓ | Lighthouse 12 |
| 4 | Front-end | JS first load, gzip | `/abs/[id]` · `/` | ≤ 190 KB | 140 KB | 207 KB · 182 KB | +17 KB ✗ (framework baseline ≈ 175 KB; d3 = 5.7 KB) | gzip of route chunks |
| 5 | Front-end | Field Web Vitals p75 | LCP / INP / CLS | ≤ 2.5 s / ≤ 200 ms / ≤ 0.1 | — | TBD — measure with Vercel Speed Insights after deploy | | Speed Insights |
| 6 | Front-end | CLI | startup to first output | ≤ 300 ms | 200 ms | 77.5 ms ± 1.9 | ✓ | hyperfine 2.0 |
| 7 | Back-end | Seed JSON | gzip size | ≤ 80 KB | — | 10–24 KB | ✓ | gzip -c |
| 8 | Middleware | `/api/graph` cold, keyless (live probe) | e2e ms | ≤ 3,500 (keyed) | 2,000 | 1,929 ms (Mistral 7B, 2 calls, 0 retries) | ✓ (n = 1) | `scripts/live-probe.ts` |
| 9 | Middleware | S2 keyless 429 rate | retries / calls | — | 40% (FINDINGS) | 8 / 18 calls = 44% (`seeds:build --live`) | | seeds:build log |
| 10 | Middleware | `/api/graph` cold, 10 random papers, **keyless, live** | p50 / p95 (200s only) · 503 share | ≤ 3,500 ms p95 (gated on key) | 2,100 ms | 4,634 / 11,384 ms · 3/10 got 503 (all OK on next request) | p95 +7,884 ✗ (keyless; S2 pool 1.1–5.3 s for 2 calls with 0 retries) | `pnpm measure` |
| 10b | Middleware | same, keyed | p95 | ≤ 3,500 ms | 2,100 ms | TBD — rerun `pnpm measure` after `S2_API_KEY` | | `pnpm measure` |
| 10c | Middleware | function overhead (e2e − s2_ms), live | ms | — | 15 ms | 159–339 ms (29–146 nodes) | | log `e2e_ms`, `s2_ms` |
| 11 | Middleware | `/api/graph` warm (CDN HIT), live | p50 / p95 | ≤ 100 ms | 60 ms | 57 / 74 ms (7/7 HIT) | ✓ | `pnpm measure` |
| 12 | Middleware | Rule steps (build from bundle) | ms | < 10 ms | 10 ms | 21 ms for all 5 seeds incl. zod parse | ✓ | seeds:build |
| 13 | Middleware | S2 headroom, HN burst | peak calls/s ÷ 1 req/s | ≤ 70% | 56% (P1) | TBD | | log `s2_calls` |
| 14 | Middleware | Error rate | 5xx share | < 0.5% | — | TBD | | log `status` |
| 15 | Middleware — AI | Hot path | tokens / TTFT | 0 / 0 | 0 | 0 | ✓ | n/a |
| 16 | Back-end | CDN hit on immediate repeat of a 200, live | % | ≥ 90% | 90% | 100% (7/7; 503s are no-store by design) | ✓ | `x-vercel-cache` |
| 17 | Infrastructure | Function peak RSS vs limit, live | limit ≥ 1.3 × peak | — | 89–110 MB peak vs 2,048 MB default (18× headroom) | ✓ | log `rss_mb` |
| 18 | Infrastructure | Cold start on user path, live | ms | ≤ 1 s | — | seed request with `cold_start:true`: e2e 1 ms in-function; instance boot not separable from logs — TBD with Vercel Observability | | log `cold_start` |
| 19 | Infrastructure | Monthly cost | $ | $0.00 (≤ $0.30) | $0.00 | TBD | | Vercel usage |
| 20 | Back-end | Blob get (stored paper, CDN miss), live preview | ms (n = 1, cold) | ≤ 150 ms | 100 ms | 173 ms get; request e2e 223 ms vs 5,320 ms for the first scrape of the same paper (2310.06825, 2026-12-02); miss lookup 75 ms | +23 ms ✗ (n = 1, cold start; re-measure p95 after traffic) | log `store_ms`, `e2e_ms` |
| 22 | Middleware | OpenAlex fallback (E3) | calls / ms | ≤ 3 calls, ≤ 2,000 ms for ≤ 100 refs | 3 / 1,000 ms | local: 3 calls / 721 ms, 58 of 60 refs, 6 branches (2609.00006, 2026-12-02). Vercel preview keyless: 429 on call 2 (shared daily budget). Keyed (`OPENALEX_API_KEY`, 2026-12-03): 58 refs, 6 branches, saved; next view `source: stored`, 0 upstream calls; Vercel ms TBD — read `oa_ms` from the first production log | ✓ keyed | log `oa_calls`, `oa_ms`, `oa_error` |
| 23 | Middleware | `/api/cron/highlights` PostHog query | ms per query (3 in parallel) | ≤ 30,000 (timeout) | 1,000–5,000 | TBD — read `query_ms` from the first `highlights_refreshed` log | | log `query_ms` |
| 24 | Middleware | `/api/highlights` warm / miss | p95 ms | ≤ 100 / ≤ 300 | 60 / 250 (Blob get as row 20) | TBD — `pnpm measure` after deploy | | `x-vercel-cache`, timing |
| 25 | Front-end | `/` with `#trending` | client JS added | 0 KB (server component) | 0 KB | 0 KB (no `use client`) | ✓ | source |
| 21 | Back-end | Stored bundle size | gzip KB per paper | ≤ 100 KB | — | 27 KB (1706.03762, 41 refs, 2026-12-01) | ✓ | gzip of `JSON.stringify(raw)` |

**Capacity (Little's law).** 2 S2 calls per cold build at 1 req/s (keyed) → 0.5 builds/s = 1,800/h. Show HN hour: 500 cold builds/h = 28% steady, 56% with 2× bursts (under the 70% flag). Concurrency = 0.14 builds/s × 2.1 s ≈ 0.3 functions in flight. The OG card reads the graph through the CDN, so it adds no S2 calls.

**Degraded mode.** S2 throttled → 503 + Retry-After, no-store → UI "retrying in Ns", one auto-retry, seed links. Batch call throttled only → lanes by citation type, cached 300 s. Both tested (`src/lib/s2.test.ts`, `src/app/api/graph/route.test.ts`, `e2e/paper.spec.ts`).

**Log fields** (`/api/graph`, one JSON line per miss): `route id status source store store_ms saved store_error ref_source oa_calls oa_ms oa_trace oa_error s2_calls s2_retries s2_ms e2e_ms nodes edges branch_mode rss_mb cold_start cache`.

## 7. Cost

Runtime: $0.00/day expected, $0.01/day ceiling (50 new papers/day, 500 views/day: 1,500 invocations/month vs 1M included; ~3 GB transfer vs 100 GB).

Briefs (ADR 0014): ≈ $0.044 per new paper on Sonnet 5.5 through AI Gateway (12K in × $2/M + 2K out × $10/M), $0 for every later view (Blob + CDN). Billed to the team's AI Gateway credits. Hard ceiling `BRIEF_DAILY_USD` = $1.00/day ≈ 22 new papers/day ≈ $30/month max; at that point new briefs return 429 until 00:00 UTC and stored ones keep serving.

Semantic Scholar (ADR 0015): every answer is kept with its time; a complete paper costs ≤ 2 S2 calls per 90 days whatever its views, a not-yet-indexed paper ≤ 1 call/day, a DOI lookup ≤ 1 call per 90 days.

Long storage (Blob, ADR 0002), at 50 new papers/day and 500 views/day: 1,500 puts/month, ≤ 15,000 gets/month (upper bound: every view a CDN miss; real misses ≈ 1 per paper per day + 1 per deploy), 41 MB/month growth. All inside the Hobby Blob allowance — TBD — verify the current limits at https://vercel.com/docs/vercel-blob/usage-and-pricing before relying on them. Caching never adds cost here: CDN hits are not invocations or Blob reads, so a longer TTL is cheaper, not dearer.
