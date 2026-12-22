/**
 * Trim raw Semantic Scholar responses (fixtures/s2/, local-only, gitignored) to the minimum the app
 * displays (fixtures/min/, committed). Also checks titles against seeds.yaml (step 2) and writes the
 * degraded fixtures used by state tests.
 * Usage: pnpm fixtures:min
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { parse } from "yaml";
import { RawBundle } from "../src/lib/schema";
import { nameAuthors } from "../src/lib/build";
import { AUTHOR_CAP, CONTEXT_CAP, CONTEXT_CHARS } from "../src/lib/normalize";

const seeds = parse(readFileSync("seeds.yaml", "utf8")) as { arxivId: string; title: string }[];
mkdirSync("fixtures/min", { recursive: true });
let failed = 0;

for (const s of seeds) {
  const src = `fixtures/s2/${s.arxivId}.json`;
  if (!existsSync(src)) { console.error(`✗ ${s.arxivId}: ${src} missing (raw fixtures are local-only)`); failed++; continue; }
  const raw = RawBundle.parse(JSON.parse(readFileSync(src, "utf8")));
  if (raw.paper.title !== s.title) { console.error(`✗ ${s.arxivId}: title "${raw.paper.title}" ≠ seeds.yaml "${s.title}"`); failed++; continue; }
  const ids = new Set(raw.references.map((r) => r.citedPaper?.paperId).filter(Boolean) as string[]);
  const min: RawBundle = {
    paper: {
      paperId: raw.paper.paperId,
      externalIds: { ArXiv: s.arxivId },
      title: raw.paper.title,
      year: raw.paper.year,
      referenceCount: raw.paper.referenceCount,
      publicationDate: raw.paper.publicationDate,
      authors: (raw.paper.authors ?? []).map((a) => ({ authorId: a.authorId, name: a.name })),
    },
    references: raw.references.map((r) => ({
      isInfluential: r.isInfluential,
      intents: r.intents,
      contexts: (r.contexts ?? []).slice(0, CONTEXT_CAP).map((c) => c.slice(0, CONTEXT_CHARS)),
      citedPaper: r.citedPaper && {
        paperId: r.citedPaper.paperId,
        externalIds: r.citedPaper.externalIds?.ArXiv ? { ArXiv: r.citedPaper.externalIds.ArXiv } : {},
        title: r.citedPaper.title,
        year: r.citedPaper.year,
        citationCount: r.citedPaper.citationCount,
        authors: (r.citedPaper.authors ?? []).slice(0, AUTHOR_CAP).map((a) => ({ authorId: a.authorId, name: a.name })),
        authorCount: (r.citedPaper.authors ?? []).length,
      },
    })),
    refEdges: (raw.refEdges ?? []).map((e) => ({ id: e.id, refs: e.refs.filter((x) => ids.has(x)) })).filter((e) => e.refs.length),
  };
  min.paper = (await nameAuthors(min, s.arxivId)).paper; // full first names, as a live build stores them
  writeFileSync(`fixtures/min/${s.arxivId}.json`, JSON.stringify(min));
  const counts = { methodology: 0, result: 0, background: 0, unlabeled: 0 };
  for (const r of raw.references) {
    const ins = r.intents ?? [];
    if (!ins.length) counts.unlabeled++;
    for (const i of ins) if (i in counts) counts[i as keyof typeof counts]++;
  }
  console.log(`✓ ${s.arxivId} ${raw.references.length} refs · ${JSON.stringify(counts)} · influential ${raw.references.filter((r) => r.isInfluential).length}`);
}

// Degraded fixtures for state tests (synthetic, no S2 content).
const base = (refs: RawBundle["references"], refEdges: RawBundle["refEdges"]): RawBundle => ({
  paper: { paperId: "synthetic-head", externalIds: { ArXiv: "2601.00001" }, title: "Synthetic Paper For State Tests", year: 2026, referenceCount: refs.length + 2, publicationDate: "2026-01-01", authors: [{ authorId: "a0", name: "Test Author" }] },
  references: refs,
  refEdges,
});
const ref = (i: number, resolved: boolean, year: number) => ({
  isInfluential: i % 3 === 0, intents: [] as string[], contexts: [`Synthetic context ${i}.`],
  citedPaper: resolved ? { paperId: `p${i}`, externalIds: {}, title: `Synthetic Reference ${i}`, year, citationCount: 10 * i, authors: [{ authorId: `a${i}`, name: `Author ${i}` }], authorCount: 1 } : { paperId: null, externalIds: null, title: `Unresolved ${i}`, year: null, citationCount: null, authors: [] },
});
const partialRefs = Array.from({ length: 12 }, (_, i) => ref(i + 1, i % 4 !== 0, 2015 + (i % 8)));
writeFileSync("fixtures/min/_partial.json", JSON.stringify(base(partialRefs, [{ id: "p2", refs: ["p3"] }, { id: "p7", refs: ["p2", "p6"] }])));
writeFileSync("fixtures/min/_lanes.json", JSON.stringify(base(partialRefs, null)));
writeFileSync("fixtures/min/_empty.json", JSON.stringify(base([], [])));

if (failed) { console.error(`${failed} seed(s) failed`); process.exit(1); }
console.log("fixtures/min written");
