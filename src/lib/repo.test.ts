import { describe, expect, it } from "vitest";
import { extractArxivIds, extractDois, parseRepo, pickDocFiles, RepoError, scanRepo } from "./repo";

describe("FE.url.parse repo branch", () => {
  it("accepts owner/name and GitHub URLs", () => {
    expect(parseRepo("moov-io/watchman")).toEqual({ owner: "moov-io", name: "watchman" });
    expect(parseRepo("https://github.com/guillermo-navas-palencia/optbinning/tree/master/doc")).toEqual({ owner: "guillermo-navas-palencia", name: "optbinning" });
    expect(parseRepo("github.com/moov-io/watchman.git")).toEqual({ owner: "moov-io", name: "watchman" });
  });
  it("rejects arXiv ids, other hosts and junk", () => {
    expect(parseRepo("hep-th/9901001")).toBeNull();
    expect(parseRepo("1706.03762")).toBeNull();
    expect(parseRepo("https://arxiv.org/abs/1706.03762")).toBeNull();
    expect(parseRepo("gitlab.com/a/b")).toBeNull();
    expect(parseRepo("Ashish Vaswani")).toBeNull();
    expect(parseRepo("")).toBeNull();
  });
});

describe("MW.repo.papers extraction (rule steps)", () => {
  it("finds arXiv ids in links, arXiv: tags and BibTeX, deduped, versions stripped", () => {
    const t = "See https://arxiv.org/abs/2001.08025v3 and arXiv:1706.03762. @article{x, eprint = {2001.08025}} pdf: arxiv.org/pdf/2203.02155.pdf";
    expect(extractArxivIds(t)).toEqual(["2001.08025", "2203.02155", "1706.03762"]);
  });
  it("finds DOIs but not arXiv's own 10.48550 DOIs", () => {
    expect(extractDois("doi: 10.1007/978-3-030-1. and https://doi.org/10.48550/arXiv.2001.08025 (10.1145/3394486.3403245)")).toEqual(["10.1007/978-3-030-1", "10.1145/3394486.3403245"]);
  });
  it("picks doc files, likely-citing names first, skips tests and vendored code", () => {
    const tree = [
      { path: "docs/intro.md", type: "blob", size: 100 },
      { path: "docs/methods.md", type: "blob", size: 100 },
      { path: "README.md", type: "blob", size: 100 },
      { path: "node_modules/x/README.md", type: "blob", size: 100 },
      { path: "tests/README.md", type: "blob", size: 100 },
      { path: "CHANGELOG.md", type: "blob", size: 100 },
      { path: "main.go", type: "blob", size: 100 },
      { path: "big.md", type: "blob", size: 900_000 },
      { path: "docs", type: "tree" },
    ];
    expect(pickDocFiles(tree)).toEqual(["README.md", "docs/methods.md", "docs/intro.md"]);
  });
});

const res = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("MW.repo.papers scanRepo", () => {
  it("reads README + docs via the tree and records where each id was found", async () => {
    const f = (async (url: string) => {
      if (url.endsWith("/repos/moov-io/watchman")) return res({ full_name: "moov-io/watchman", description: "sanctions search", stargazers_count: 400 });
      if (url.includes("/git/trees/")) return res({ tree: [{ path: "README.md", type: "blob", size: 10 }, { path: "docs/search.md", type: "blob", size: 10 }] });
      if (url.endsWith("/README.md")) return res("no papers here, doi 10.1000/xyz123");
      if (url.endsWith("/docs/search.md")) return res("Jaro-Winkler, see arXiv:2001.08025");
      return res("", 404);
    }) as typeof fetch;
    const s = await scanRepo({ owner: "moov-io", name: "watchman" }, f, "");
    expect(s.repo).toEqual({ fullName: "moov-io/watchman", url: "https://github.com/moov-io/watchman", description: "sanctions search", stars: 400 });
    expect(s.arxivIds).toEqual(["2001.08025"]);
    expect(s.foundIn).toEqual({ "2001.08025": "docs/search.md" });
    expect(s.dois).toEqual(["10.1000/xyz123"]);
    expect(s.filesRead).toBe(2);
    expect(s.warnings).toEqual([]);
  });
  it("falls back to README + CITATION.cff with a warning when the API is unavailable", async () => {
    const f = (async (url: string) => {
      if (url.startsWith("https://api.github.com")) return res({ message: "rate limited" }, 403);
      if (url.endsWith("/README.md")) return res("arxiv.org/abs/1706.03762");
      return res("", 404);
    }) as typeof fetch;
    const s = await scanRepo({ owner: "a", name: "b" }, f, "");
    expect(s.arxivIds).toEqual(["1706.03762"]);
    expect(s.warnings.length).toBe(1);
  });
  it("throws not_found when the API is rate-limited and every raw read 404s", async () => {
    const f = (async (url: string) => (url.startsWith("https://api.github.com") ? res({}, 403) : res("", 404))) as typeof fetch;
    await expect(scanRepo({ owner: "a", name: "nope" }, f, "")).rejects.toMatchObject({ kind: "not_found" });
  });
  it("throws upstream when GitHub is unreachable", async () => {
    const f = (async () => { throw new Error("ECONNRESET"); }) as typeof fetch;
    await expect(scanRepo({ owner: "a", name: "b" }, f, "")).rejects.toMatchObject({ kind: "upstream" });
  });
  it("throws not_found on a GitHub 404", async () => {
    const f = (async () => res({ message: "Not Found" }, 404)) as typeof fetch;
    await expect(scanRepo({ owner: "a", name: "nope" }, f, "")).rejects.toBeInstanceOf(RepoError);
  });
});
