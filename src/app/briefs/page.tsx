import { pathOfKey } from "@/lib/parse";
import type { Metadata } from "next";
import Link from "next/link";
import { Footer, Header } from "@/components/Shell";
import { listBriefs } from "@/lib/brief/serve";

/** FE.briefs.render — every paper that has a brief, newest first. ISR 60 s. */
export const revalidate = 60;
export const metadata: Metadata = { title: "Briefs · lineage", description: "Every paper Lineage has briefed: what it set out to prove, what it found, and what that is worth in dollars." };

export default async function BriefsPage() {
  const { total, briefs } = await listBriefs(500);
  return (
    <div style={{ minHeight: "100vh" }}>
      <Header />
      <main className="briefsidx">
        <div className="mono" style={{ fontSize: 12.5, color: "var(--ac)" }}>$ lineage briefs list</div>
        <h1 className="h1">Briefs</h1>
        <p className="mu" style={{ maxWidth: 760, fontSize: 15.5, margin: "0 0 22px" }}>
          {total} paper{total === 1 ? "" : "s"} briefed so far. Each opens on its Bottom line: what the authors set out to prove, what they found (numbers checked against the paper), and what it is worth in dollars. Paste any arXiv link to add one.
        </p>
        {total === 0 ? <p className="mono mu">Nothing yet.</p> : (
          <ol className="briefrows">
            {briefs.map((b) => (
              <li key={b.key}>
                <Link href={`${pathOfKey(b.key)}?tab=brief`} className="t">{b.title}</Link>
                <div className="mono mu meta">{b.key} · briefed {b.generatedAt.slice(0, 10)}{b.partial ? " · abstract only" : ""} · <Link href={pathOfKey(b.key)}>graph</Link></div>
                <p>{b.purpose}</p>
              </li>
            ))}
          </ol>
        )}
        <p className="mono mu" style={{ fontSize: 12 }}><a href="/api/briefs">JSON</a> · MCP <code>briefs_list</code></p>
      </main>
      <Footer />
    </div>
  );
}
