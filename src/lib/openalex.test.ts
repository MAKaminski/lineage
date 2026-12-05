import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLive } from "./build";
import { arxivIdOf, displayName, fetchOpenAlexReferences, shortId, toReferences, withKey } from "./openalex";
import { REQUEST_POLICY } from "./s2";
import { Graph } from "./schema";

/** Synthetic OpenAlex-shaped records (no real OpenAlex content). */
const W = (n: number, refs: number[], extra: Record<string, unknown> = {}) => ({
  id: `https://openalex.org/W${n}`,
  ids: { doi: `https://doi.org/10.48550/arxiv.21${String(n).padStart(2, "0")}.0000${n}` },
  title: `Reference ${n}`,
  publication_year: 2018 + n,
  cited_by_count: n * 10,
  authorships: [{ author: { id: `https://openalex.org/A${n}`, display_name: `Author ${n}` } }],
  referenced_works: refs.map((r) => `https://openalex.org/W${r}`),
  ...extra,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

describe("MW.oa.fetch rule steps", () => {
  it("withKey appends api_key only when a key is set", () => {
    expect(withKey("https://x/works?select=id", "k 1")).toBe("https://x/works?select=id&api_key=k%201");
    expect(withKey("https://x/works/W1", "k")).toBe("https://x/works/W1?api_key=k");
    expect(withKey("https://x/works?select=id", "")).toBe("https://x/works?select=id");
  });

  it("shortId strips the OpenAlex URL", () => {
    expect(shortId("https://openalex.org/W123")).toBe("W123");
  });

  it("arxivIdOf reads the arXiv DOI first, then an arxiv.org landing page, and drops versions", () => {
    expect(arxivIdOf({ ids: { doi: "https://doi.org/10.48550/arxiv.2305.10601" } })).toBe("2305.10601");
    expect(arxivIdOf({ ids: { doi: "https://doi.org/10.48550/arXiv.hep-th/9901001" } })).toBe("hep-th/9901001");
    expect(arxivIdOf({ ids: { doi: "https://doi.org/10.1145/1" }, locations: [{ landing_page_url: "https://arxiv.org/abs/2302.04761v3" }] })).toBe("2302.04761");
    expect(arxivIdOf({ ids: { doi: "https://doi.org/10.1145/1" }, locations: [{ landing_page_url: "https://dl.acm.org/x" }] })).toBeNull();
  });

  it('displayName flips "Last, First" but leaves suffixes and plain names', () => {
    expect(displayName("Cong, Xin")).toBe("Xin Cong");
    expect(displayName("Yankai Lin")).toBe("Yankai Lin");
    expect(displayName("Smith, Jr.")).toBe("Smith, Jr.");
    expect(displayName(null)).toBeNull();
  });

  it("toReferences maps works to untyped, uninfluential references with ref→ref edges", () => {
    const { references, refEdges } = toReferences([W(1, []), W(2, [1, 99])]);
    expect(references[1]).toMatchObject({ isInfluential: false, intents: [], contexts: [], citedPaper: { paperId: "W2", year: 2020, citationCount: 20, externalIds: { OpenAlex: "W2", ArXiv: "2102.00002" } } });
    expect(refEdges).toEqual([{ id: "W1", refs: [] }, { id: "W2", refs: ["W1", "W99"] }]);
  });

  it("fetches the paper, then references in pages of 50, preserving order and dropping unresolved ids", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => i + 1);
    const urls: string[] = [];
    const f = vi.fn(async (u: string | URL | Request) => {
      const url = String(u);
      urls.push(url);
      if (url.includes("/works/doi:")) return json({ id: "https://openalex.org/W0", referenced_works: ids.map((i) => `https://openalex.org/W${i}`), referenced_works_count: 60 });
      const asked = decodeURIComponent(url).match(/openalex_id:([^&]+)/)![1].split("|");
      return json({ results: asked.filter((id) => id !== "W7").reverse().map((id) => W(Number(id.slice(1)), [])) });
    }) as unknown as typeof fetch;
    const r = await fetchOpenAlexReferences("10.48550/arXiv.2609.00006", f);
    expect(urls[0]).toContain("/works/doi:10.48550/arXiv.2609.00006");
    expect(urls).toHaveLength(3); // 1 paper + ceil(60 / 50)
    expect(r.listed).toBe(60);
    expect(r.refs!.references).toHaveLength(59); // W7 not returned
    expect(r.refs!.references.map((x) => x.citedPaper!.paperId).slice(0, 3)).toEqual(["W1", "W2", "W3"]);
  });

  it("OpenAlex with no references → refs null", async () => {
    const f = (async () => json({ id: "https://openalex.org/W0", referenced_works: [], referenced_works_count: 0 })) as unknown as typeof fetch;
    expect((await fetchOpenAlexReferences("10.48550/arXiv.2609.00006", f)).refs).toBeNull();
  });
});

/** S2 that has the paper but 0 references; OpenAlex behind it. */
function stack(oa: "ok" | "down" | "empty") {
  return vi.fn(async (u: string | URL | Request) => {
    const url = String(u);
    if (url.includes("api.semanticscholar.org") && url.includes("/references")) return json({ data: [] });
    if (url.includes("api.semanticscholar.org") && url.includes("/paper/batch")) return json([{ paperId: "s2head", title: "Synthetic Head", year: 2026, referenceCount: 0, authors: [{ authorId: "h1", name: "Head Author" }] }]);
    if (oa === "down") return json({}, 503);
    if (url.includes("/works/doi:")) return json({ id: "https://openalex.org/W0", referenced_works: oa === "empty" ? [] : [1, 2, 3, 4].map((i) => `https://openalex.org/W${i}`), referenced_works_count: oa === "empty" ? 0 : 4 });
    return json({ results: [W(1, []), W(2, [1]), W(3, [2]), W(4, [3])] });
  }) as unknown as typeof fetch;
}
const FAST = { ...REQUEST_POLICY, backoffMs: () => 0 };

describe("MW.graph.build with the E3 fallback", () => {
  it("S2 0 refs → references from OpenAlex, untyped, stamped refSource=openalex, branches from OpenAlex edges", async () => {
    const { graph, raw, oa } = await buildLive("2609.00006", FAST, stack("ok"));
    const g = Graph.parse(graph);
    expect(raw.refSource).toBe("openalex");
    expect(g.meta.refSource).toBe("openalex");
    expect(g.head.title).toBe("Synthetic Head"); // HEAD stays from S2
    expect(g.stats.refs).toBe(4);
    expect(g.nodes.every((n) => n.primary === "untyped" && n.points === 1 && n.contexts.length === 0)).toBe(true);
    expect(g.edges.length).toBeGreaterThan(0);
    expect(g.meta.warnings[0]).toMatch(/come from OpenAlex/);
    expect(g.meta.warnings.join(" ")).not.toMatch(/Semantic Scholar has not labeled/);
    expect(oa).toMatchObject({ calls: 2, error: null });
  });

  it("OpenAlex down → the empty S2 graph is still served, error recorded, no throw", async () => {
    const { graph, oa } = await buildLive("2609.00006", FAST, stack("down"));
    expect(graph.stats.refs).toBe(0);
    expect(graph.meta.refSource).toBeUndefined();
    expect(oa?.error).toMatch(/^upstream: OpenAlex returned 503/);
    expect(oa?.calls).toBe(1);
    expect(oa?.trace).toEqual([expect.stringMatching(/^oa-work:503:/)]);
  });

  it("OpenAlex also empty → empty graph, no refSource stamp", async () => {
    const { graph } = await buildLive("2609.00006", FAST, stack("empty"));
    expect(graph.stats.refs).toBe(0);
    expect(graph.meta.refSource).toBeUndefined();
  });

  it("S2 has references → OpenAlex is never called", async () => {
    const f = vi.fn(async (u: string | URL | Request) => {
      const url = String(u);
      if (url.includes("openalex")) throw new Error("OpenAlex must not be called");
      if (url.includes("/references")) return json({ data: [{ isInfluential: false, intents: ["methodology"], contexts: ["c"], citedPaper: { paperId: "p1", title: "P1", year: 2020, authors: [] } }] });
      return json([{ paperId: "s2head", title: "Head", year: 2026, referenceCount: 1, authors: [] }, { paperId: "p1", references: [] }]);
    }) as unknown as typeof fetch;
    const { raw, oa } = await buildLive("2601.00001", FAST, f);
    expect(raw.refSource).toBeUndefined();
    expect(oa).toBeNull();
  });
});
