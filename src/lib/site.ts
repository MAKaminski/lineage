export const SITE = {
  host: "lineage-graph.vercel.app",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://lineage-graph.vercel.app",
  repo: "https://github.com/MAKaminski/lineage",
};

/** OpenAlex work ids ("W123…") come from the E3 fallback (ADR 0003); everything else is a Semantic Scholar id. */
export const isOpenAlexId = (id?: string | null) => !!id && /^W\d+$/.test(id);

export const paperLink = (paperId?: string | null) =>
  isOpenAlexId(paperId)
    ? `https://openalex.org/works/${paperId}`
    : paperId && !paperId.startsWith("unresolved:")
      ? `https://www.semanticscholar.org/paper/${paperId}?utm_source=api`
      : "https://www.semanticscholar.org/?utm_source=api";

export const arxivLink = (id: string) => `https://arxiv.org/abs/${id}`;

/** Palette index → CSS var. -1 = misc grey. */
export const branchColor = (i: number) => (i < 0 ? "var(--bm)" : `var(--b${i % 6})`);
export const typeColor = (p: string) => `var(--t-${p})`;
