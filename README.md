# lineage

```bash
pnpm i && pnpm dev   # → http://localhost:3000
```

**`git log --graph` for research papers.** Find your favorite papers and see what went into making them: which earlier ideas merged into the method, who those ideas came from, and how much each one counts.

```
arxiv.org/abs/1706.03762  →  lineage-graph.vercel.app/abs/1706.03762
```

Swap the host in any arXiv link, paste it into the command bar, or type a researcher's name. Live at **https://lineage-graph.vercel.app**. Free, open source, and there is no AI model anywhere on the request path: every number is a rule you can check.

[![The 35-second tour: Attention Is All You Need, its blame and stakes, then Ashish Vaswani's timeline](public/video/lineage-explainer-poster.jpg)](https://youtu.be/g1RFML4PwVg)

▶ [Watch the 35-second tour on YouTube](https://youtu.be/g1RFML4PwVg) (sound on; captions available) · [download the MP4](public/video/lineage-explainer.mp4)

## Use it in Claude (MCP)

Lineage is also a remote MCP server: **`https://lineage-graph.vercel.app/mcp`** (no sign-in, read-only).

In Claude (web, desktop or Cowork): **Settings → Connectors → Add custom connector**, paste the URL, then ask *"map the lineage of arXiv 1706.03762"*. In Claude Code: `claude mcp add --transport http lineage https://lineage-graph.vercel.app/mcp`.

| Tool | Returns |
|---|---|
| `paper_map` | The idea branches as an **interactive graph drawn right in the chat** (an MCP App), plus the ASCII graph for the model |
| `paper_blame` | The same view opened on blame: who the lineage traces back to |
| `paper_stakes` | The same view opened on stakes: each branch's share and the HHI |
| `author_search` | OpenAlex author ids for a name |
| `author_timeline` | A researcher's works by year, with arXiv ids to feed back into `paper_map` |
| `repo_map` | The arXiv papers a GitHub repo cites, each with its largest idea branches |

In clients that support MCP Apps, the graph renders inline with the three tabs; click any ancestor to open its own lineage in place, or "Open in Lineage ↗" for the full site. Other clients get the same facts as text.

## Try it

| Link | What you'll see |
|---|---|
| [Attention Is All You Need](https://lineage-graph.vercel.app/abs/1706.03762) | 41 references in 5 idea branches; the neural machine translation branch owns 61% of the paper |
| [LoRA](https://lineage-graph.vercel.app/abs/2106.09685) | Changing weights cheaply, and where that idea came from |
| [MeMo: Memory as a Model](https://lineage-graph.vercel.app/abs/2605.15156) | A brand-new paper whose ancestry is the story |
| [Ashish Vaswani](https://lineage-graph.vercel.app/author/A5103024730) | 60 works from 2006 to 2026 on one timeline; 27 on arXiv, each opening its own lineage |
| [Any author](https://lineage-graph.vercel.app/author?q=Yejin%20Choi) | Type a full name in the command bar; ambiguous names show a short pick list |
| [optbinning](https://lineage-graph.vercel.app/repo/guillermo-navas-palencia/optbinning) | The papers behind a Python library: optimal binning and counterfactual scorecards, each as its own lineage |
| [watchman](https://lineage-graph.vercel.app/repo/moov-io/watchman) | A Go sanctions-screening service whose matching paper is cited only in its `docs/` |

## The views

| View | Shortcut | Answers |
|---|---|---|
| `log --graph` | `1` | Which lines of work merged into this paper, on a time axis. `r` replays it year by year |
| merges | `m` | Every other earlier reference a paper cites, dashed; hover a branch to see its merge-base ◆. `lineage paper merges <id>` lists each branch pair |
| `blame` | `2` | Who the lineage traces back to, ranked, with each person's arithmetic shown |
| `stakes` | `3` | A cap table of ideas: what share of the paper each branch owns, plus how concentrated it is (HHI) |
| `checkout` | `Enter` | Re-root on any ancestor and keep walking back, including ones not on arXiv (opened by Semantic Scholar id at `/paper/<id>`) |
| author timeline | type a name | Every work by year, coloured by type (journal, preprint, conference, thesis, book) |
| repo | type `owner/repo` | The papers behind the code: every arXiv paper the repo's README, CITATION.cff and docs cite, each with its lineage |

Everything is reachable from the keyboard: `⌘K` opens the palette with the same commands as the CLI.

## How the numbers work

- **References**: two [Semantic Scholar](https://www.semanticscholar.org/?utm_source=api) calls per new paper: its references (citing sentences, citation type, influential flag), then which references cite each other. When Semantic Scholar has the paper but no references, they come from [OpenAlex](https://openalex.org) (untyped, no citing sentences).
- **Branches**: each reference's parent is the most recent earlier reference it cites, influential first. The parent chains are the idea branches. When citations between references are too sparse (over 35% of points left in `misc/`), the leftovers are grouped by a shared title word into `~word/` topic branches, marked as topics rather than citation chains.
- **Points** per reference = 1 + 2 if influential + 1 if cited for methodology. **Stake** = branch points ÷ total points. **HHI** = Σ stake² (1.0 = one branch owns everything).
- **Blame** credits each reference's points to its authors; the formula is printed next to every name.
- **Authors** come from OpenAlex: one merged profile per person with ORCID, work types and venues. Works with an arXiv id link to their own lineage.

Full method and known limits (untyped citations, unresolved references, depth 1): [/about](https://lineage-graph.vercel.app/about).

## Papers behind a repo

Paste `owner/repo` (or any github.com URL) into the command bar. Lineage reads the README, `CITATION.cff` and up to 24 doc files, finds every arXiv link, `arXiv:` tag and BibTeX `eprint`, and maps up to 8 of those papers. DOIs that are not on arXiv are listed but not mapped. Maintainers can copy a README badge from the page:

```markdown
[![lineage](https://img.shields.io/badge/lineage-2_papers-3ddc97)](https://lineage-graph.vercel.app/repo/OWNER/REPO)
```

## Fast and free to run

- The first view of a paper scrapes Semantic Scholar once and stores the result (one private Vercel Blob object per paper, ~27 KB gzip). Every later view is rebuilt from storage by rules in ~5 ms, with 0 upstream calls. The CDN caches each graph for a day.
- Measured 2026-12-02: a stored paper served in 223 ms end to end vs 5,320 ms for its first scrape.
- One Vercel Hobby project, no database, $0/day at expected traffic.

## CLI

```bash
pnpm lineage paper map 1706.03762          # the graph as text
pnpm lineage paper blame 1706.03762        # ranked people with their math
pnpm lineage paper stakes 1706.03762       # branch shares and HHI
pnpm lineage paper merges 1706.03762       # where branch pairs converge (merge-base)
pnpm lineage paper map doi:10.1162/neco.1997.9.8.1735   # papers not on arXiv: by DOI …
pnpm lineage paper map s2:2e9d221c206e9503ceb452302d68d10e293f2a10   # … or Semantic Scholar id
pnpm lineage author search "Ashish Vaswani"
pnpm lineage author timeline A5103024730
pnpm lineage repo map moov-io/watchman     # the papers behind a GitHub repo
pnpm lineage highlights list               # trending this week (--post: ready-to-paste text, --json: GET /api/highlights)
```

Every command takes `--json` and returns the same schema as the API route it calls. `LINEAGE_API` points the CLI at another deployment.

## Develop

| Command | Does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js app |
| `pnpm test:unit` | Vitest: rule steps, API clients, API contract, CLI registry |
| `pnpm test:e2e` | Playwright on the 5 seeds (needs `pnpm build`) |
| `pnpm seeds:build [--live]` | Rebuild seed graphs from `fixtures/min` (or live from Semantic Scholar) |
| `pnpm arch` | Regenerate the command tables in `ARCHITECTURE.md` from the registry |

Optional env: `S2_API_KEY` (Semantic Scholar; without it the shared public pool is used with retry and backoff), `OPENALEX_API_KEY` (free at openalex.org/settings/api-key; needed on Vercel for the OpenAlex fallback and author timelines), `BLOB_READ_WRITE_TOKEN` or a connected Blob store (long storage; off when absent).

**Releases.** The stable version is the latest [`vX.Y.Z` release](https://github.com/MAKaminski/lineage/releases/latest); `main` is what's live and can be ahead of it. Each release's deploy notes (env vars, limits, smoke test, rollback) are in [`CHANGELOG.md`](CHANGELOG.md).

`src/commands.ts` is the one registry for CLI commands, ⌘K entries, shortcuts and MCP tools. `processes.yaml` maps every process ID to its code. [`ARCHITECTURE.md`](ARCHITECTURE.md) has the ERD, five-layer architecture, sequence diagrams and operating envelope; decisions are in [`.claude/decisions/`](.claude/decisions/).

## The tour video

Recorded from the live site with Playwright (`scripts/video/`), so it can be re-cut when the UI changes: `record.mjs` drives the browser scene by scene, `music.py` synthesizes the music bed from scratch (no samples), and `compose.py` muxes it with ffmpeg. The narration is the [Kokoro](https://github.com/hexgrad/kokoro) v1.0 "af_heart" voice (Apache-2.0); the music is cut to the scenes, with a riser into "Meet Lineage" and a held chord on the end card.

---

Data from [Semantic Scholar](https://www.semanticscholar.org/?utm_source=api) and [OpenAlex](https://openalex.org). Not affiliated with arXiv, Semantic Scholar or OpenAlex.
