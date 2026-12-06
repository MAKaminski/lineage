import type { Metadata } from "next";
import { cliCommands } from "@/commands";
import { Footer, Header } from "@/components/Shell";

export const metadata: Metadata = { title: "Method and limits" };

export default function About() {
  return (
    <div style={{ minHeight: "100vh" }}>
      <Header />
      <main style={{ maxWidth: 760, margin: "0 auto", padding: "32px 20px 48px", lineHeight: 1.6, fontSize: 15 }}>
        <h1 style={{ fontSize: 30, letterSpacing: "-0.02em" }}>How Lineage works</h1>
        <p>Lineage reads a paper&apos;s references from <a href="https://www.semanticscholar.org/?utm_source=api">Semantic Scholar</a> and draws them like <code>git log --graph</code>. The paper is <b>HEAD</b>; each reference is a commit. No AI model is involved: every number is a rule you can check.</p>
        <h2>Branches</h2>
        <p>Two calls to Semantic Scholar per new paper: its references (with the citing sentences, citation type and an &quot;influential&quot; flag), then which of those references cite each other. Each reference&apos;s <i>parent</i> is the most recent earlier reference it cites, influential ones first. Parent chains form branches; a fork only becomes its own branch when it carries at least 6% of the points. The six biggest branches are named after their highest-scoring paper; the rest share <code>misc/</code>.</p>
        <p>Some papers cite many works that rarely cite each other, so most references land in <code>misc/</code>. When <code>misc/</code> holds more than 35% of the points, its papers first join a named branch that shares a distinctive title word, then papers sharing a word form <b>topic branches</b> named <code>~word/</code> (at least two papers each, up to six branches in all). The <code>~</code> marks a topic grouping by title, not a chain of citations; anything left stays in <code>misc/</code>.</p>
        <p>Merges: every other earlier reference a paper cites is drawn as a merge; the merge-base is the most recent shared ancestor.</p>
        <h2>Papers behind a repo</h2>
        <p>Paste <code>owner/repo</code> or a GitHub URL. Lineage reads the README, <code>CITATION.cff</code> and up to 24 doc files from the repository, collects arXiv links, <code>arXiv:</code> tags and BibTeX <code>eprint</code> fields with plain pattern matching, and maps up to 8 of those papers. DOIs that are not on arXiv are listed but not mapped. If GitHub&apos;s API is rate-limited, only the README and <code>CITATION.cff</code> are read, and the page says so.</p>
        <h2>Points, blame and stakes</h2>
        <p>Points per reference = 1 + 2 if influential + 1 if methodology. A branch&apos;s stake is its points ÷ all points; HHI = Σ stake² (under 0.15 diverse, 0.15–0.25 moderate, above concentrated). Blame credits each of a paper&apos;s first 10 authors with its points; HEAD&apos;s own authors are listed apart.</p>
        <h2>Limits</h2>
        <ul>
          <li>New papers often have no citation types yet. Those references show as <b>untyped</b> (no guessing: a keyword classifier scored worse than always saying &quot;background&quot;).</li>
          <li>Some references don&apos;t resolve to a Semantic Scholar paper; they appear as <b>detached</b> and are counted in the stats. Lines that are not citations at all (checklist questions, figure text, single words) score 0 and are folded as &quot;lines skipped&quot;, as are garbled repeats of a reference already listed. When Semantic Scholar leaves a real work detached, its title is looked up in OpenAlex once; only an exact title match within a year counts, and the commit says <b>matched by title</b>.</li>
          <li>When Semantic Scholar has a paper but no references for it, they come from <a href="https://openalex.org">OpenAlex</a>. OpenAlex records no citing sentences or citation types, so those graphs are all <b>untyped</b> (1 point per reference); branches still form from how the references cite each other.</li>
          <li>Very new papers can take a few days to be indexed.</li>
          <li>Depth is one hop: the paper&apos;s own references. Any reference Semantic Scholar resolves can be checked out, on arXiv or not: papers not on arXiv open at <code>/paper/&lt;Semantic Scholar id&gt;</code>, and a DOI works too (<code>/doi/10.1162/neco.1997.9.8.1735</code>).</li>
        </ul>
        <h2>CLI</h2>
        <pre className="mono panel" style={{ padding: 14, fontSize: 12.5, overflowX: "auto" }}>{cliCommands.map((c) => `lineage ${c.noun} ${c.verb}${c.arg ? ` <${c.arg.name}>` : ""}`.padEnd(38) + c.help).join("\n")}</pre>
        <p className="mu" style={{ fontSize: 13 }}>Data © Semantic Scholar, used under its API license with attribution; fallback reference data from OpenAlex (CC0). Lineage is not affiliated with arXiv, Semantic Scholar or OpenAlex.</p>
      </main>
      <Footer />
    </div>
  );
}
