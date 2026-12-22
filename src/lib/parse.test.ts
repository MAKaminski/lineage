import { describe, expect, it } from "vitest";
import { parsePaper, pathOfKey } from "./parse";

const LSTM = "10.1162/neco.1997.9.8.1735";
const HEX = "2e9d221c206e9503ceb452302d68d10e293f2a10";

describe("FE.url.parse → PaperRef (OPP-2.1)", () => {
  const arxiv: [string, string][] = [
    ["2605.15156", "2605.15156"], ["2605.15156v2", "2605.15156"], ["arxiv.org/abs/2605.15156", "2605.15156"],
    ["https://arxiv.org/abs/2605.15156v1", "2605.15156"], ["https://arxiv.org/pdf/2605.15156", "2605.15156"],
    ["https://arxiv.org/pdf/2605.15156v3.pdf", "2605.15156"], ["lineage-graph.vercel.app/abs/1706.03762", "1706.03762"],
    ["  1706.03762  ", "1706.03762"], ["hep-th/9901001", "hep-th/9901001"], ["math.GT/0309136", "math.GT/0309136"],
    ["https://arxiv.org/abs/cs/0112017v1", "cs/0112017"], ["arXiv:0704.0001", "0704.0001"],
  ];
  it.each(arxiv)("12 existing arXiv inputs unchanged: %s", (raw, id) => expect(parsePaper(raw)).toMatchObject({ ok: true, kind: "arxiv", id, key: id, path: `/abs/${id}` }));

  const fresh: [string, string, string][] = [
    [LSTM, "doi", `doi:${LSTM}`],
    [`doi:${LSTM}`, "doi", `doi:${LSTM}`],
    [`https://doi.org/${LSTM}`, "doi", `doi:${LSTM}`],
    [`dx.doi.org/${LSTM}`, "doi", `doi:${LSTM}`],
    [`https://lineage-graph.vercel.app/doi/${LSTM}`, "doi", `doi:${LSTM}`],
    ["10.5555/2627435.2670313", "doi", "doi:10.5555/2627435.2670313"],
    ["https://doi.org/10.48550/arXiv.1706.03762", "arxiv", "1706.03762"],
    [HEX, "s2", `s2:${HEX}`],
    [`s2:${HEX}`, "s2", `s2:${HEX}`],
    [`https://www.semanticscholar.org/paper/Long-Short-Term-Memory-Hochreiter-Schmidhuber/${HEX}`, "s2", `s2:${HEX}`],
  ];
  it.each(fresh)("10 new inputs: %s", (raw, kind, key) => expect(parsePaper(raw)).toMatchObject({ ok: true, kind, key, path: pathOfKey(key) }));

  const MED = "10.64898/2026.02.11.25342657", BIO = "10.1101/2020.03.24.20042937", OLD = "10.1101/339747";
  const preprints: [string, string][] = [
    [`https://www.medrxiv.org/content/${MED}v1.full.pdf`, MED],
    [`https://www.medrxiv.org/content/${MED}v1.full.pdf+html`, MED],
    [`https://www.medrxiv.org/content/${MED}v2.full-text`, MED],
    [`https://www.medrxiv.org/content/${MED}v1?rss=1`, MED],
    [`medrxiv.org/content/${MED}`, MED],
    [`https://www.medrxiv.org/content/medrxiv/early/2026/02/11/2026.02.11.25342657.full.pdf`, ""],
    [`https://www.biorxiv.org/content/${BIO}v3.supplementary-material`, BIO],
    [`https://www.biorxiv.org/content/${OLD}v2.abstract`, OLD],
    [`https://www.biorxiv.org/content/${OLD}v2/`, OLD],
    [`https://doi.org/${MED}v1`, MED],
    [`${MED}v1`, MED],
    [MED, MED],
  ];
  it.each(preprints)("medRxiv / bioRxiv: %s", (raw, id) => {
    if (id) expect(parsePaper(raw)).toMatchObject({ ok: true, kind: "doi", key: `doi:${id}`, path: `/doi/${id}` });
    else expect(parsePaper(raw).ok).toBe(false); // the pre-2019 "early" path carries no DOI prefix: rejected, not guessed
  });
  it("other 10.1101 DOIs (CSHL journals) keep their full suffix", () => expect(parsePaper("10.1101/gr.229102.117")).toMatchObject({ key: "doi:10.1101/gr.229102.117" }));

  const invalid = ["", "10.1234", "doi:", "10.12/x", "s2:abc123", HEX.slice(0, 39), "https://example.com/paper/xyz", "hello world"];
  it.each(invalid)("8 invalid: %s", (raw) => expect(parsePaper(raw).ok).toBe(false));

  it("paths round-trip through the routes", () => {
    expect(pathOfKey(`s2:${HEX}`)).toBe(`/paper/${HEX}`);
    expect(pathOfKey(`doi:${LSTM}`)).toBe(`/doi/${LSTM}`);
    expect(parsePaper(`lineage-graph.vercel.app/paper/${HEX}`)).toMatchObject({ kind: "s2", key: `s2:${HEX}` });
  });
});
