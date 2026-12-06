"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { RepoPaper, RepoPapers } from "@/lib/schema";
import { branchColor, SITE } from "@/lib/site";
import { track } from "@/lib/analytics";
import { Footer, Header } from "./Shell";

/** FE.repo.render (ADR 0007): the papers behind a GitHub repo. Same shell and panel pattern as the author view. */

const Frame = ({ initial, children }: { initial: string; children: React.ReactNode }) => (
  <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
    <Header initial={initial} />
    <main style={{ flex: 1, padding: "24px 16px", maxWidth: 980, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>{children}</main>
    <Footer />
  </div>
);

export const badgeMarkdown = (r: RepoPapers) => {
  const n = r.papers.length;
  const label = `${n}_paper${n === 1 ? "" : "s"}`;
  return `[![lineage: ${n} paper${n === 1 ? "" : "s"}](https://img.shields.io/badge/lineage-${label}-3ddc97)](${SITE.url}/repo/${r.repo.fullName})`;
};

function PaperCard({ p, repo }: { p: RepoPaper; repo: string }) {
  const src = `https://github.com/${repo}/blob/HEAD/${p.foundIn}`;
  if (p.status !== "ok") return (
    <div className="panel" style={{ padding: 14 }}>
      <div className="mono" style={{ fontSize: 13 }}><Link href={`/abs/${p.arxivId}`} style={{ color: "var(--hash)" }}>{p.arxivId}</Link> <span className="mu">· cited in <a href={src} target="_blank" rel="noreferrer">{p.foundIn}</a></span></div>
      <div className="mu" style={{ fontSize: 13, marginTop: 6 }}>{p.status === "skipped" ? "Not mapped yet. " : ""}{p.message} <Link href={`/abs/${p.arxivId}`}>Open its lineage →</Link></div>
    </div>
  );
  return (
    <Link href={`/abs/${p.arxivId}`} className="panel" style={{ display: "block", padding: 14, textDecoration: "none", color: "var(--tx)" }}>
      <div className="mono mu" style={{ fontSize: 12 }}><span style={{ color: "var(--hash)" }}>{p.arxivId}</span> · {p.year ?? "?"} · {p.refs} refs · cited in {p.foundIn}</div>
      <div style={{ fontWeight: 600, fontSize: 15, margin: "4px 0 8px" }}>{p.title}</div>
      {p.svg && <div aria-hidden style={{ maxHeight: 220, overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: p.svg.replace("<svg ", '<svg width="100%" height="auto" ') }} />}
      <div className="mono" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8, fontSize: 12 }}>
        {p.branches.length ? p.branches.map((b) => <span key={b.name} className="tag" style={{ color: branchColor(b.color), width: "auto" }}>{b.name} {(b.stake * 100).toFixed(0)}%</span>) : <span className="mu">no named branches</span>}
      </div>
    </Link>
  );
}

function RepoView({ r }: { r: RepoPapers }) {
  const [copied, setCopied] = useState(false);
  const badge = badgeMarkdown(r);
  useEffect(() => { track("repo_mapped", { repo: r.repo.fullName, papers: r.papers.length }); }, [r]);
  return (
    <Frame initial={r.repo.fullName}>
      <div className="cap">REPO · THE PAPERS BEHIND THE CODE</div>
      <h1 style={{ fontSize: 24, margin: "6px 0 4px", overflowWrap: "anywhere" }}><a href={r.repo.url} target="_blank" rel="noreferrer" style={{ color: "var(--tx)" }}>{r.repo.fullName}</a>{r.repo.stars !== null && <span className="mu mono" style={{ fontSize: 14, fontWeight: 400 }}> ★ {r.repo.stars.toLocaleString("en-US")}</span>}</h1>
      {r.repo.description && <div className="mu" style={{ fontSize: 14, marginBottom: 10 }}>{r.repo.description}</div>}
      <div className="mono mu" style={{ fontSize: 12.5, marginBottom: 14, overflowWrap: "anywhere" }}>$ lineage repo map {r.repo.fullName} · {r.filesRead} doc file{r.filesRead === 1 ? "" : "s"} read · {r.arxivIdsFound} arXiv paper{r.arxivIdsFound === 1 ? "" : "s"} found</div>
      {r.warnings.map((w) => <div key={w} className="banner" style={{ margin: "0 0 12px" }}>{w}</div>)}

      {r.papers.length === 0 ? (
        <div className="panel" style={{ padding: 18 }}>
          <div className="mono" style={{ fontSize: 13 }}><span style={{ color: "var(--warn)" }}>warning:</span> this repo cites no arXiv papers</div>
          <div className="mu" style={{ fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>
            Lineage looks for arxiv.org links, <code>arXiv:</code> tags and BibTeX <code>eprint</code> fields in the README, CITATION.cff and doc files.
            {r.dois.length ? ` It found ${r.dois.length} DOI${r.dois.length > 1 ? "s" : ""} that are not on arXiv, so they are listed below but not mapped.` : " Add a CITATION.cff or an arXiv link to the README and it shows up here."}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 440px), 1fr))", gap: 12 }}>
          {r.papers.map((p) => <PaperCard key={p.arxivId} p={p} repo={r.repo.fullName} />)}
        </div>
      )}

      {r.dois.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary className="mono mu" style={{ fontSize: 12.5, cursor: "pointer" }}>{r.dois.length} DOI{r.dois.length > 1 ? "s" : ""} not on arXiv (not mapped)</summary>
          <ul className="mono" style={{ fontSize: 12.5 }}>{r.dois.map((d) => <li key={d}><a href={`https://doi.org/${d}`} target="_blank" rel="noreferrer">{d}</a></li>)}</ul>
        </details>
      )}

      {r.papers.length > 0 && (
        <section className="panel" style={{ padding: 14, marginTop: 18 }}>
          <div className="cap">README BADGE</div>
          <div style={{ fontSize: 13, margin: "6px 0 8px" }} className="mu">Maintainers: paste this into your README to link the research behind the code.</div>
          <pre className="mono" style={{ fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all", margin: 0, padding: 10, background: "var(--bg)", borderRadius: 8 }}>{badge}</pre>
          <button className="btn" style={{ marginTop: 8 }} onClick={() => navigator.clipboard?.writeText(badge).then(() => setCopied(true), () => {})}>{copied ? "✓ copied" : "Copy markdown"}</button>
        </section>
      )}
    </Frame>
  );
}

/** /repo/[owner]/[name] → RepoPapers. A cold repo builds each paper live, so loading can take tens of seconds. */
export function RepoLoader({ repo }: { repo: string }) {
  const [s, setS] = useState<{ k: "loading" } | { k: "ready"; r: RepoPapers } | { k: "error"; m: string; status: number }>({ k: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [sec, setSec] = useState(0);
  useEffect(() => {
    let alive = true;
    const t = setInterval(() => setSec((x) => x + 1), 1000);
    fetch(`/api/repo/${repo}`)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!alive) return;
        setS(res.ok ? { k: "ready", r: body as RepoPapers } : { k: "error", m: (body as { message?: string }).message ?? `Request failed (${res.status}).`, status: res.status });
      })
      .catch(() => alive && setS({ k: "error", m: "Network error. Check your connection.", status: 0 }))
      .finally(() => clearInterval(t));
    return () => { alive = false; clearInterval(t); };
  }, [repo, attempt]);
  if (s.k === "ready") return <RepoView r={s.r} />;
  return (
    <Frame initial={repo}>
      <div className="cap">REPO · THE PAPERS BEHIND THE CODE</div>
      <h1 style={{ fontSize: 24, margin: "6px 0 10px", overflowWrap: "anywhere" }}>{repo}</h1>
      {s.k === "loading" && (
        <pre className="mono mu" style={{ fontSize: 12.5, lineHeight: 1.7, margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }} aria-live="polite">
{`$ lineage repo map ${repo}
reading README, CITATION.cff and docs…
${sec >= 2 ? "mapping each cited paper (new papers build live, ~3 s each)…\n" : ""}${sec}s`}
        </pre>
      )}
      {s.k === "error" && (
        <div>
          <div className="mono" role="alert"><span style={{ color: "var(--err)" }}>error:</span> {s.m}</div>
          {s.status !== 404 && s.status !== 400 && <button className="btn" style={{ marginTop: 10 }} onClick={() => { setS({ k: "loading" }); setSec(0); setAttempt((a) => a + 1); }}>retry</button>}
        </div>
      )}
    </Frame>
  );
}
