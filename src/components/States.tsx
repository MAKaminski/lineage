"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { arxivLink } from "@/lib/site";
import { Footer, Header } from "./Shell";

const SEEDS: [string, string][] = [["2605.15156", "MeMo: Memory as a Model (2026)"], ["2202.05262", "ROME (2022)"]];
const Card = ({ cap, children }: { cap: string; children: React.ReactNode }) => (
  <section className="panel" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 10, maxWidth: 560, margin: "40px auto" }}>
    <div className="cap">{cap}</div>
    {children}
  </section>
);
export const StateShell = ({ id, children }: { id: string; children: React.ReactNode }) => (
  <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
    <Header initial={id ? `arxiv.org/abs/${id}` : ""} />
    <div style={{ flex: 1, padding: "0 16px" }}>{children}</div>
    <Footer />
  </div>
);

const SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
/** Loading — a clone log, not a spinner. Steps are paced to the expected ~2 s cold build. */
export function Loading({ id }: { id: string }) {
  const [t, setT] = useState(0);
  useEffect(() => { const i = setInterval(() => setT((x) => x + 1), 120); return () => clearInterval(i); }, []);
  const s = t * 120;
  const step = (ms: number, done: string, doing: string) => (s >= ms ? <><span style={{ color: "var(--ac)" }}>✓</span> {done}</> : <><span style={{ color: "var(--hash)" }}>{SPIN[t % SPIN.length]}</span> {doing}</>);
  return (
    <StateShell id={id}>
      <Card cap="LOADING · CLONING LINEAGE">
        <pre className="mono" style={{ margin: 0, font: "12.5px/1.7 var(--font-geist-mono)", color: "var(--tx2)", whiteSpace: "pre-wrap" }} aria-live="polite">
{`$ lineage paper checkout ${id}
Cloning lineage of arXiv:${id}…
`}{step(900, "references fetched", "fetching references…")}{"\n"}{s >= 900 ? step(1900, "cross-citations fetched", "fetching cross-citations…") : null}{"\n"}{s >= 1900 ? <><span style={{ color: "var(--hash)" }}>{SPIN[t % SPIN.length]}</span> assigning branches…</> : null}
        </pre>
        <div style={{ height: 6, background: "var(--chip)", borderRadius: 3, overflow: "hidden", marginTop: "auto" }}>
          <div style={{ width: `${Math.min(92, (s / 2600) * 100)}%`, height: "100%", background: "var(--ac)", transition: "width .12s linear" }} />
        </div>
        <div className="mu" style={{ fontSize: 13 }}>About 2–3 seconds for a new paper. Instant after that.</div>
      </Card>
    </StateShell>
  );
}

export function Empty({ id }: { id: string }) {
  return (
    <StateShell id={id}>
      <Card cap="EMPTY">
        <pre className="mono" style={{ margin: 0, fontSize: 12.5, color: "var(--tx2)" }}><span style={{ color: "var(--warn)" }}>warning:</span> no history yet for this paper</pre>
        <div style={{ fontSize: 15, fontWeight: 600 }}>Semantic Scholar hasn&apos;t indexed this paper yet</div>
        <div className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>Very new papers can take a few days to appear. Check back, or walk a mapped history:</div>
        {SEEDS.map(([sid, t]) => <Link key={sid} href={`/abs/${sid}`} style={{ fontSize: 14 }}>{t}</Link>)}
        <a href={arxivLink(id)} target="_blank" rel="noreferrer" style={{ fontSize: 14, marginTop: 8 }}>Open this paper on arXiv ↗</a>
      </Card>
    </StateShell>
  );
}

export function UpstreamError({ id, retryAfter, onRetry, autoRetry }: { id: string; retryAfter: number; onRetry: () => void; autoRetry: boolean }) {
  const [left, setLeft] = useState(retryAfter);
  useEffect(() => {
    if (!autoRetry) return;
    if (left <= 0) { onRetry(); return; }
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [left, autoRetry, onRetry]);
  return (
    <StateShell id={id}>
      <Card cap="ERROR">
        <pre className="mono" style={{ margin: 0, font: "12.5px/1.7 var(--font-geist-mono)", color: "var(--tx2)" }}>
          <span style={{ color: "var(--err)" }}>error:</span> upstream busy (429){"\n"}{autoRetry ? `retrying in ${Math.max(0, left)}s…` : "retry did not succeed"}
        </pre>
        <div className="mu" style={{ fontSize: 13, lineHeight: 1.5 }}>Semantic Scholar is rate-limiting right now. {autoRetry ? "This retries by itself once." : "Try again in a minute."}</div>
        <button className="btn btn-ac" style={{ alignSelf: "flex-start", minHeight: 44 }} onClick={onRetry}>Retry now</button>
        <Link href="/#seeds" style={{ fontSize: 14 }}>Browse the five mapped histories meanwhile</Link>
      </Card>
    </StateShell>
  );
}

export function BadId({ raw, message }: { raw: string; message: string }) {
  return (
    <StateShell id="">
      <Card cap="ERROR">
        <div className="mono" style={{ fontSize: 12.5, lineHeight: 1.6, color: "var(--mu)" }}><span style={{ color: "var(--err)" }}>error:</span> {message}</div>
        <div className="mu" style={{ fontSize: 13 }}>Paste an arXiv link like <code>arxiv.org/abs/2605.15156</code> into the bar above, or start from a <Link href="/#seeds">mapped history</Link>.</div>
        <span className="sr">{raw}</span>
      </Card>
    </StateShell>
  );
}

export function GenericError({ id, message, onRetry }: { id: string; message: string; onRetry: () => void }) {
  return (
    <StateShell id={id}>
      <Card cap="ERROR">
        <pre className="mono" style={{ margin: 0, fontSize: 12.5, color: "var(--tx2)", whiteSpace: "pre-wrap" }}><span style={{ color: "var(--err)" }}>error:</span> {message}</pre>
        <button className="btn btn-ac" style={{ alignSelf: "flex-start", minHeight: 44 }} onClick={onRetry}>Retry</button>
        <Link href="/#seeds" style={{ fontSize: 14 }}>Browse the five mapped histories</Link>
      </Card>
    </StateShell>
  );
}
