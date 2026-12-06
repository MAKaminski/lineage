"use client";

import type { Branch, Graph, Node } from "@/lib/schema";
import { arxivLink, branchColor, isOpenAlexId, paperLink, typeColor } from "@/lib/site";
import { nodeKey } from "@/lib/parse";

export const pct = (x: number) => (x * 100).toFixed(1) + "%";
export const hashOf = (n: Node) => n.arxivId ?? (n.resolved ? `${isOpenAlexId(n.id) ? "oa" : "s2"}:${n.id.slice(0, 7)}` : "detached");
export const authorsShort = (n: Node) =>
  n.authors.length === 0 ? "—" : n.authorCount > 2 || n.authors.length > 2 ? `${lastName(n.authors[0].name)} et al.` : n.authors.map((a) => lastName(a.name)).join(", ");
const lastName = (s: string) => s.trim().split(/\s+/).slice(-1)[0];

export function Tag({ b, branchId, label }: { b?: Branch; branchId: string; label?: string }) {
  const c = branchColor(b?.color ?? -1);
  return <span className="tag" style={{ color: c }} title={label ?? `${branchId}/`}>{label ?? (branchId === "misc" ? "misc/" : `${branchId}/`)}</span>;
}

export function TypeLabel({ n }: { n: Node }) {
  return <span className="type" style={{ color: typeColor(n.primary) }}>{n.primary}{n.influential ? " ★" : ""}</span>;
}

export function StatTicker({ g }: { g: Graph }) {
  const s = g.stats;
  const tiles: [string, string, string][] = [
    ["REFS", String(s.refs), `${s.resolved} resolved`],
    ["INFLUENTIAL", String(s.influential), `of ${s.resolved}`],
    ["BRANCHES", String(s.branches), g.meta.branchMode === "lanes" ? "lanes" : ""],
    ["OLDEST", s.oldest ? String(s.oldest) : "—", ""],
    ["SPAN", s.span !== null ? String(s.span) : "—", "years"],
    ["MEDIAN AGE", s.medianAge !== null ? String(s.medianAge) : "—", "years"],
    ["TOP-2 SHARE", (s.top2Share * 100).toFixed(1), "%"],
    ["HHI", s.hhi.toFixed(2), concentration(s.hhi)],
  ];
  return (
    <section aria-label="Lineage stats" className="ticker">
      {tiles.map(([k, v, u]) => (
        <div className="tile" key={k}><div className="cap">{k}</div><div className="v">{v} <small>{u}</small></div></div>
      ))}
    </section>
  );
}
export const concentration = (h: number) => (h < 0.15 ? "diverse" : h < 0.25 ? "moderate" : "concentrated");

/** "not citations (checklist or figure text)" and/or "repeats of another reference". */
function skippedWhy(ns: Node[]): string {
  const parts: string[] = [];
  if (ns.some((n) => n.kind === "notCitation")) parts.push("not citations (checklist or figure text)");
  if (ns.some((n) => n.kind === "duplicate")) parts.push("repeats of another reference");
  return parts.join("; ");
}

export function CommitLog({ g, rows, sel, onPick, onCheckout }: { g: Graph; rows: Node[]; sel: string | null; onPick: (id: string) => void; onCheckout: (id: string) => void }) {
  const bmap = new Map(g.branches.map((b) => [b.id, b]));
  const skipped = rows.filter((n) => n.kind);
  return (
    <div className="panel log" role="listbox" aria-label="Commit log">
      {rows.filter((n) => !n.kind).map((n) => (
        <button
          key={n.id}
          className="row"
          role="option"
          aria-selected={sel === n.id}
          data-commit={n.id}
          onClick={() => onPick(n.id)}
          onDoubleClick={() => { const k = nodeKey(n); if (k) onCheckout(k); }}
        >
          <span style={{ color: branchColor(bmap.get(n.branch)?.color ?? -1), width: 14, flex: "none", fontWeight: 700 }}>*</span>
          <span className="hash">{hashOf(n)}</span>
          {n.resolved ? <Tag b={bmap.get(n.branch)} branchId={n.branch} /> : <Tag branchId="misc" label="detached" />}
          <span className="title">{n.title}</span>
          <span className="mu" style={{ width: 150, flex: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{authorsShort(n)}</span>
          <span className="mu" style={{ width: 44, flex: "none" }}>{n.year ?? "—"}</span>
          <TypeLabel n={n} />
          <span style={{ width: 28, flex: "none", textAlign: "right" }}>+{n.points}</span>
        </button>
      ))}
      {skipped.length > 0 && (
        <details className="mu" style={{ padding: "6px 10px", fontSize: 12 }} data-skipped={skipped.length}>
          <summary style={{ cursor: "pointer" }}>{skipped.length} line{skipped.length === 1 ? "" : "s"} skipped: {skippedWhy(skipped)}, +0 pts</summary>
          {skipped.map((n) => <div key={n.id} className="mono" style={{ padding: "2px 0 2px 14px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{n.title}</div>)}
        </details>
      )}
      <div className="mu" style={{ padding: "8px 10px", fontSize: 11.5 }}>j / k move · enter = checkout (re-root on that paper) · o = open · f = filter type</div>
    </div>
  );
}

export function ShowPanel({ g, n, onCheckout }: { g: Graph; n: Node | undefined; onCheckout: (id: string) => void }) {
  if (!n) return <div className="panel show mu">Select a commit to see why it was cited.</div>;
  const b = g.branches.find((x) => x.id === n.branch);
  const headShort = g.head.title.includes(":") ? g.head.title.split(":")[0] : g.head.title.split(/\s+/).slice(0, 4).join(" ") + "…";
  return (
    <div className="panel show" aria-live="polite">
      <div style={{ color: "var(--hash)" }}>commit {hashOf(n)} {n.resolved ? <Tag b={b} branchId={n.branch} /> : <Tag branchId="misc" label="detached" />}{n.resolution === "title-match" ? <span className="mu" title="Semantic Scholar left this reference detached; it was matched to OpenAlex by exact title and year (±1)"> · matched by title</span> : null}</div>
      <div className="mu">Author: <span style={{ color: "var(--tx)" }}>{n.authors.map((a) => a.name).join(", ") || "—"}{n.authorCount > n.authors.length ? ` +${n.authorCount - n.authors.length} more` : ""}</span></div>
      <div className="mu">Date:   <span style={{ color: "var(--tx)" }}>{n.year ?? "—"}</span> · <span style={{ color: typeColor(n.primary) }}>{n.primary}</span>{n.influential ? " · influential ★" : ""} · +{n.points} pts</div>
      <h3>{n.title}</h3>
      <div style={{ color: "var(--hunk)" }}>@@ cited by {headShort} @@</div>
      {n.contexts.length ? n.contexts.map((c, i) => <div className="hunk" key={i}>+ {c}</div>) : <div className="hunk mu">+ (no citing sentence recorded by {isOpenAlexId(n.id) && !n.resolution ? "OpenAlex" : "Semantic Scholar"})</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        <button className="btn btn-ac" disabled={!nodeKey(n)} title={nodeKey(n) ? `Re-root on this paper${n.arxivId ? "" : " (not on arXiv: opened by its Semantic Scholar id)"}` : `No Semantic Scholar record — open on ${isOpenAlexId(n.id) ? "OpenAlex" : "Semantic Scholar"} instead`} onClick={() => { const k = nodeKey(n); if (k) onCheckout(k); }}>checkout ↵</button>
        {n.arxivId && <a className="btn" href={arxivLink(n.arxivId)} target="_blank" rel="noreferrer">arXiv ↗</a>}
        <a className="btn" href={paperLink(n.resolved ? n.id : null)} target="_blank" rel="noreferrer">{isOpenAlexId(n.id) ? "OpenAlex" : "S2"} ↗</a>
      </div>
    </div>
  );
}

export function MiniStakes({ g }: { g: Graph }) {
  return (
    <div className="panel" style={{ padding: "14px 16px" }}>
      <div className="cap" style={{ marginBottom: 10 }}>IDEA STAKES BY BRANCH</div>
      <div className="bar" style={{ height: 14 }}>{g.branches.map((b) => <div key={b.id} style={{ flex: `${b.points} 1 0`, background: branchColor(b.color) }} />)}</div>
      {g.branches.map((b) => (
        <div key={b.id} className="mono" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, marginTop: 8 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, flex: "none", background: branchColor(b.color) }} />
          <span style={{ flex: 1 }}>{b.name}</span><span className="mu">{pct(b.stake)}</span>
        </div>
      ))}
    </div>
  );
}

export function RefFlow({ g }: { g: Graph }) {
  const v = (from: string, to: string) => g.sankey.find((e) => e.from === from && e.to === to)?.value ?? 0;
  const types = (["methodology", "result", "background", "untyped"] as const).map((t) => [t, v("resolved", t), v(t, "influential")] as const).filter(([, n]) => n);
  const total = g.stats.refs || 1;
  return (
    <div className="panel" style={{ padding: "14px 16px" }}>
      <div className="cap" style={{ marginBottom: 10 }}>REFERENCE FLOW</div>
      <div className="mono" style={{ fontSize: 12, lineHeight: 1.8 }}>
        <div>{g.stats.refs} listed → <span style={{ color: "var(--tx)" }}>{g.stats.resolved} resolved</span>{g.stats.refs - g.stats.resolved ? <span className="mu"> · {g.stats.refs - g.stats.resolved} detached</span> : null}{g.meta.skipped ? <span className="mu"> · {g.meta.skipped.notCitation + (g.meta.skipped.duplicate ?? 0)} skipped</span> : null}{g.meta.recovered ? <span className="mu"> · {g.meta.recovered} matched by title</span> : null}</div>
        <div className="bar" style={{ height: 10, margin: "6px 0" }}>
          {types.map(([t, n]) => <div key={t} title={`${t}: ${n}`} style={{ flex: `${n} 1 0`, background: typeColor(t) }} />)}
          {g.stats.refs - g.stats.resolved > 0 && <div style={{ flex: `${g.stats.refs - g.stats.resolved} 1 0`, background: "var(--chip)" }} />}
        </div>
        {types.map(([t, n, inf]) => <div key={t}><span style={{ color: typeColor(t) }}>{t}</span> <span className="mu">{n} ({((n / total) * 100).toFixed(0)}%) · {inf} influential</span></div>)}
        {g.meta.referenceCountGap ? <div className="mu">S2 lists {g.head.referenceCount}; returned {g.stats.refs} (Δ {g.meta.referenceCountGap})</div> : null}
      </div>
    </div>
  );
}

export function Blame({ g }: { g: Graph }) {
  const bmap = new Map(g.branches.map((b) => [b.id, b]));
  const max = Math.max(1, ...g.people.map((p) => p.score));
  return (
    <div className="panel" style={{ padding: "16px 18px", overflowX: "auto" }}>
      <h2 style={{ fontSize: 18, margin: "0 0 4px" }}>blame — who the lineage traces back to</h2>
      <p className="mu" style={{ fontSize: 13, margin: "0 0 12px" }}>
        Each author&apos;s stake = their papers&apos; influence points ÷ {g.stats.totalPoints} total. Points per paper = 1 + 2 if influential + 1 if methodology (untyped papers get no methodology bonus). First 10 authors per paper are credited. {g.headAuthors.length} HEAD authors are listed apart.
      </p>
      {g.people.length === 0 && <div className="mu">No authors to rank.</div>}
      {g.people.slice(0, 15).map((p, i) => (
        <div className="peoplerow" key={p.authorId ?? p.name}>
          <span className="mu" style={{ width: 22 }}>{i + 1}</span>
          <span style={{ width: 180, fontFamily: "var(--font-geist-sans)", fontSize: 14, fontWeight: 500 }} title={p.paperShorts.join(", ")}>{p.name}</span>
          <Tag b={bmap.get(p.branch)} branchId={p.branch} />
          <span className="track"><span style={{ display: "block", height: "100%", width: `${(p.score / max) * 100}%`, background: branchColor(bmap.get(p.branch)?.color ?? -1) }} /></span>
          <span className="mu" style={{ width: 170, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.math}>{p.math}</span>
          <BlameChips g={g} p={p} />
          <span style={{ width: 56, textAlign: "right", fontWeight: 600 }}>{pct(p.stake)}</span>
        </div>
      ))}
      <div className="peoplerow mu" style={{ fontSize: 12 }}>HEAD: {g.headAuthors.map((a) => a.name).join(", ")}</div>
    </div>
  );
}

/** issue #9: how many branches a person spans, and where their top two converge */
function BlameChips({ g, p }: { g: Graph; p: Graph["people"][number] }) {
  const named = (p.branches ?? []).filter((b) => b !== "misc");
  if (named.length < 2) return <span style={{ width: 260, flex: "none" }} />;
  const base = p.mergeBase ? g.nodes.find((n) => n.id === p.mergeBase) : null;
  const chip = { fontSize: 11, padding: "1px 6px", border: "1px solid var(--line)", borderRadius: 10, whiteSpace: "nowrap" as const };
  return (
    <span className="mono mu" style={{ width: 260, flex: "none", display: "flex", gap: 4, overflow: "hidden" }} data-blame-chips>
      <span style={chip} title={named.map((b) => b + "/").join(", ")}>{named.length} branches</span>
      <span style={chip} title={base ? `${named[0]}/ and ${named[1]}/ both trace back to ${base.title} (${base.year ?? "?"})` : `${named[0]}/ and ${named[1]}/ share no ancestor in this reference list`}>{base ? `merge-base: ${base.short}` : "independent at depth 1"}</span>
    </span>
  );
}

export function Stakes({ g }: { g: Graph }) {
  const terms = g.branches.map((b) => b.stake.toFixed(3) + "²");
  const shown = terms.length > 6 ? terms.slice(0, 6).join(" + ") + " + …" : terms.join(" + ");
  const shorts = (b: Branch) => g.nodes.filter((n) => n.branch === b.id).sort((x, y) => y.points - x.points).slice(0, 3).map((n) => n.short).join(", ");
  return (
    <div className="panel" style={{ padding: "16px 18px" }}>
      <h2 style={{ fontSize: 18, margin: "0 0 4px" }}>stakes — the cap table of this paper&apos;s ideas</h2>
      <p className="mu" style={{ fontSize: 13, margin: "0 0 14px" }}>Share of influence points by idea branch. HHI = {shown} = {g.stats.hhi.toFixed(2)} ({concentration(g.stats.hhi)}).</p>
      <div className="bar" style={{ height: 44, borderRadius: 8 }}>
        {g.branches.map((b) => (
          <div key={b.id} style={{ flex: `${b.points} 1 0`, background: branchColor(b.color), color: "#0b0d10", font: "600 12.5px var(--font-geist-mono)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>{b.stake >= 0.06 ? pct(b.stake) : ""}</div>
        ))}
      </div>
      {g.branches.map((b) => (
        <div key={b.id} className="mono" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--line)", fontSize: 13 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, flex: "none", background: branchColor(b.color) }} />
          <span style={{ width: 140 }}>{b.name}</span>
          <span className="mu" style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{shorts(b)}{b.nodes.length > 3 ? ` +${b.nodes.length - 3}` : ""}</span>
          <span className="mu">{b.points} / {g.stats.totalPoints} pts</span>
          <span style={{ width: 60, textAlign: "right", fontWeight: 600 }}>{pct(b.stake)}</span>
        </div>
      ))}
    </div>
  );
}
