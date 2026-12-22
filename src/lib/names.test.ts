import { afterEach, describe, expect, it, vi } from "vitest";
import { fullNames, isAbbreviated } from "./openalex";
import type { RawBundle } from "./schema";
import { serveGraph } from "./serve-graph";
import { memoryStore, setStore } from "./store";

const names = (s2: string[], printed: string[]) =>
  fullNames(s2.map((name) => ({ name })), { authorships: printed.map((p) => ({ raw_author_name: p, author: { display_name: p } })) }).map((a) => a.name);

describe("MW.author.names (rules)", () => {
  it("knows an initial from a name", () => {
    for (const n of ["R. Gajbhiye", "R Gajbhiye", "J.-P. Serre", "V. K."]) expect(isAbbreviated(n), n).toBe(true);
    for (const n of ["Rubal Gajbhiye", "Aidan N. Gomez", "Lu Wang", ""]) expect(isAbbreviated(n), n).toBe(false);
  });
  it("same-length lists match by position and surname", () => {
    expect(names(["R. Gajbhiye", "A. T", "K. Low", "L. Kaiser", "A. Gomez"], ["Rubal Gajbhiye", "Aneesh T", "Low, Bryan Kian Hsiang", "Łukasz Kaiser", "Aidan N.Gomez"]))
      .toEqual(["Rubal Gajbhiye", "Aneesh T", "Bryan Kian Hsiang Low", "Łukasz Kaiser", "Aidan N. Gomez"]);
  });
  it("must-refuse: another surname, an ambiguous match, or only initials change nothing", () => {
    expect(names(["R. Gajbhiye"], ["Rubal Patel"])).toEqual(["R. Gajbhiye"]);
    expect(names(["J. Wang"], ["Jun Wang", "Jie Wang"])).toEqual(["J. Wang"]);
    expect(names(["R. Gajbhiye"], ["R. Gajbhiye"])).toEqual(["R. Gajbhiye"]);
    expect(names(["R. Gajbhiye"], ["Rubal Gajbhiye", "New Author"])).toEqual(["Rubal Gajbhiye"]);
  });
});

describe("stored bundles get names once, without Semantic Scholar", () => {
  afterEach(() => setStore(null));
  const key = `s2:${"ab".repeat(20)}`;
  const bundle = (): RawBundle => ({
    paper: { paperId: "ab".repeat(20), externalIds: { DOI: "10.64898/x" }, title: "T", year: 2026, authors: [{ authorId: "1", name: "R. Gajbhiye" }] },
    references: [{ citedPaper: { paperId: "p1", title: "A Reference Paper Title", year: 2020, authors: [{ name: "A B" }] } }], refEdges: [], fetchedAt: new Date().toISOString(),
  });
  it("fills in, stores, and does not ask again", async () => {
    const store = memoryStore({ [key]: bundle() }); setStore(store);
    const f = vi.fn(async () => Response.json({ authorships: [{ raw_author_name: "Rubal Gajbhiye" }] })) as unknown as typeof fetch;
    for (let i = 0; i < 2; i++) expect(await serveGraph(key, null, "test", f)).toMatchObject({ ok: true, graph: { head: { authors: [{ authorId: "1", name: "Rubal Gajbhiye" }] } } });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("OpenAlex down: the page still loads with initials and asks next time", async () => {
    const store = memoryStore({ [key]: bundle() }); setStore(store);
    const f = vi.fn(async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    expect(await serveGraph(key, null, "test", f)).toMatchObject({ ok: true, graph: { head: { authors: [{ name: "R. Gajbhiye" }] } } });
    expect(store.data.get(key)?.namesAt).toBeUndefined();
  });
});
