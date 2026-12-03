# lineage

```bash
pnpm i && pnpm dev   # → http://localhost:3000
```

**`git log --graph` for research papers.** Paste an arXiv link, or swap the host in any paper URL:

```
arxiv.org/abs/2605.15156  →  lineage-graph.vercel.app/abs/2605.15156
```

You get the idea branches that merged into the paper (`log --graph`), the people the lineage traces back to (`blame`), and how much of the paper each branch owns (`stakes`). Type an author's name instead and you get their works on a timeline; every arXiv paper on it opens its own lineage. Every number is a rule step you can check; there is no AI model anywhere on the request path.

Live: https://lineage-graph.vercel.app

## How it works

- Two [Semantic Scholar](https://www.semanticscholar.org/?utm_source=api) calls per new paper: its references (citing sentences, citation type, influential flag), then which references cite each other. If Semantic Scholar has the paper but no references, they come from [OpenAlex](https://openalex.org) instead (no citing sentences or citation types, so every reference is untyped).
- Branches: each reference's parent is the most recent earlier reference it cites (influential first). Points = 1 + 2·influential + 1·methodology; stake = branch points ÷ total; HHI = Σ stake².
- The first view of a paper scrapes Semantic Scholar once and saves the result to long storage (a private Vercel Blob object per paper). Every later view is built from storage with 0 upstream calls, and the Vercel CDN caches the graph for a day. Papers with no parsed references yet are not saved, so they are re-checked hourly. The five seed graphs (`public/seeds/`) are static.
- One service (Vercel Hobby), no database, $0/day at expected traffic.

## Commands

| Command | Does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js app |
| `pnpm test:unit` | Vitest: rule steps, S2 client, API contract, CLI registry |
| `pnpm test:e2e` | Playwright on the 5 seeds (needs `pnpm build`) |
| `pnpm seeds:build [--live]` | Rebuild seed graphs from `fixtures/min` (or live from Semantic Scholar) |
| `pnpm lineage <noun> <verb>` | CLI, e.g. `pnpm lineage paper map 2605.15156`, `paper blame`, `paper stakes`, `paper checkout`, `author search "<name>"`, `author timeline <id>`, `seeds list`; all take `--json` |

Optional env: `OPENALEX_API_KEY` (free at openalex.org/settings/api-key; needed on Vercel for the OpenAlex fallback, whose keyless daily budget is shared across Vercel), `BLOB_READ_WRITE_TOKEN` (long storage; set by connecting a Blob store, off when absent), `S2_API_KEY` (Semantic Scholar key; without it the public shared pool is used with retry/backoff). `LINEAGE_API` points the CLI at another deployment.

## Layout

`src/commands.ts` is the one registry for CLI commands, ⌘K entries and shortcuts. `processes.yaml` maps every process ID to its code. `ARCHITECTURE.md` has the ERD, five-layer architecture, sequence diagrams and the operating envelope.

---

Data from [Semantic Scholar](https://www.semanticscholar.org/?utm_source=api) and [OpenAlex](https://openalex.org). Not affiliated with arXiv, Semantic Scholar or OpenAlex.
