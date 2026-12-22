"use client";

import { useEffect, useState } from "react";
import { RELATION, sourceLabel, verdictEvidence } from "@/lib/brief/label";
import type { Brief, Verdict } from "@/lib/brief/schema";
import { parsePaper } from "@/lib/parse";

/** FE.brief.render — the Bottom line (Purpose / Discovered / Dollars), then drill-downs: metrics → flow, benefits & costs → tables. */

export type BriefState =
  | { status: "loading" }
  | { status: "ready"; brief: Brief }
  | { status: "error"; kind: string; message: string };

/** Fires on every paper lookup (ADR 0014: "every lookup"); a stored brief returns at $0 from the CDN. */
export function useBrief(key: string): BriefState {
  const [s, set] = useState<BriefState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    fetch(`/api/brief/${key}`)
      .then(async (r) => {
        const body = await r.json();
        if (!live) return;
        set(r.ok ? { status: "ready", brief: body as Brief } : { status: "error", kind: body.kind ?? "upstream", message: body.message ?? `Brief failed (${r.status})` });
      })
      .catch(() => live && set({ status: "error", kind: "upstream", message: "Could not reach Lineage. Reload to retry." }));
    return () => void (live = false);
  }, [key]);
  return s;
}

/** One-line Purpose strip shown above every tab, linking into the Brief. */
export function BriefStrip({ s, onOpen }: { s: BriefState; onOpen: () => void }) {
  if (s.status !== "ready") return null;
  return (
    <button className="briefstrip" onClick={onOpen} data-brief-strip>
      <span className="cap">PURPOSE</span>
      <span>{s.brief.purpose}</span>
      <span className="mu" style={{ whiteSpace: "nowrap" }}>brief →</span>
    </button>
  );
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString("en-US") : String(v));

function Metrics({ b }: { b: Brief }) {
  if (!b.metrics.length) return <p className="mu">No headline metrics were printed in the text Lineage could read.</p>;
  return (
    <div className="bmetrics">
      {b.metrics.map((m) => {
        const max = Math.max(Math.abs(m.value), Math.abs(m.baseline ?? 0)) || 1;
        const better = m.baseline === null ? null : m.betterIs === "higher" ? m.value > m.baseline : m.value < m.baseline;
        const rel = m.baseline ? ((m.value - m.baseline) / Math.abs(m.baseline)) * 100 : null;
        return (
          <div key={m.label} className="bmetric">
            <div className="blabel">{m.label}<span className="mu"> · {m.betterIs} is better</span></div>
            <div className="brow"><span className="mono">paper</span><span className="btrack"><i style={{ width: `${(Math.abs(m.value) / max) * 100}%`, background: "var(--ac)" }} /></span><b className="mono">{fmt(m.value)}</b></div>
            {m.baseline !== null && (
              <div className="brow"><span className="mono mu">{m.baselineName ?? "baseline"}</span><span className="btrack"><i style={{ width: `${(Math.abs(m.baseline) / max) * 100}%`, background: "var(--bm)" }} /></span><span className="mono mu">{fmt(m.baseline)}</span></div>
            )}
            {rel !== null && <div className="mono" style={{ fontSize: 12, color: better ? "var(--ac)" : "var(--b4)" }}>{rel > 0 ? "+" : ""}{rel.toFixed(1)}% vs {m.baselineName ?? "baseline"}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** What the paper determined, as logic: A | better than | B | evidence. */
function Verdicts({ rows }: { rows: Verdict[] }) {
  return (
    <ul className="bverdicts" data-brief-verdicts>
      {rows.map((v, i) => (
        <li key={i}>
          <span className="vside">{v.subject}</span>{" "}
          <span className="vrel mono" data-tone={RELATION[v.relation].tone}>{RELATION[v.relation].text}</span>{" "}
          <span className="vside">{v.object}</span>{" "}
          <span className="vwhy mono mu">{verdictEvidence(v)}</span>
        </li>
      ))}
    </ul>
  );
}

export function BriefPanel({ s }: { s: BriefState }) {
  if (s.status === "loading") {
    return (
      <div className="panel brief" role="status" data-brief-state="loading">
        <h2>Reading the paper…</h2>
        <p className="mu">A first lookup reads the full text and writes the brief once (about 30–40 seconds). After that it opens instantly for everyone.</p>
      </div>
    );
  }
  if (s.status === "error") {
    return (
      <div className="panel brief" role="status" data-brief-state={s.kind}>
        <h2>{s.kind === "budget" ? "Today's new-brief budget is used up" : "No brief for this paper yet"}</h2>
        <p className="mu">{s.message}</p>
      </div>
    );
  }
  const b = s.brief;
  return (
    <div className="panel brief" data-brief-state="ready">
      {b.partial && <div className="banner" style={{ margin: "0 0 14px" }}>Only the {sourceLabel(b)} could be read, so this brief has fewer numbers and no tables.</div>}
      <dl className="bline">
        <dt>Purpose</dt><dd>{b.purpose}</dd>
        <dt>Discovered</dt><dd><ol>{b.discovered.map((d) => <li key={d}>{d}</li>)}</ol></dd>
        {!!b.verdicts?.length && <><dt>Determined</dt><dd><Verdicts rows={b.verdicts} /></dd></>}
        <dt>Dollars</dt>
        <dd>
          <p style={{ margin: "0 0 8px" }}>{b.dollars.summary}</p>
          <pre className="bmath">{b.dollars.math.join("\n")}</pre>
          <ul className="mu" style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13 }}>{b.dollars.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </dd>
      </dl>
      {b.unverified.length > 0 && <p className="mono" style={{ fontSize: 12, color: "var(--hash)" }}>Not found in the paper text, check before quoting: {b.unverified.join(", ")}</p>}

      <details open>
        <summary>Headline metrics</summary>
        <Metrics b={b} />
      </details>
      <details>
        <summary>Flow: how the method works</summary>
        <ol className="bflow">{b.flow.map((f) => <li key={f.step}><b>{f.step}</b><span className="mu">{f.detail}</span></li>)}</ol>
        <details>
          <summary>Benefits and costs</summary>
          <div className="bcols">
            <div><div className="cap">BENEFITS</div><ul>{b.benefits.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><div className="cap">COSTS AND LIMITS</div><ul>{b.costs.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          {b.tables.length > 0 && (
            <details>
              <summary>Tables from the paper ({b.tables.length})</summary>
              {b.tables.map((t) => (
                <div key={t.caption} className="btable">
                  <div className="mu" style={{ fontSize: 12.5, margin: "10px 0 6px" }}>{t.caption}</div>
                  <div style={{ overflowX: "auto" }}><table><tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}</tr>)}</tbody></table></div>
                </div>
              ))}
            </details>
          )}
        </details>
      </details>
      <p className="mu mono" style={{ fontSize: 11.5, marginTop: 14 }}>
        Written once by {b.model} on {b.generatedAt.slice(0, 10)} from the {sourceLabel(b)} · findings checked against the paper · dollars are an illustration with labeled assumptions · ${b.usage.usd.toFixed(3)}
      </p>
    </div>
  );
}

/** A paper Semantic Scholar has not indexed yet has no graph, but its brief only needs the text: show it under the empty/error state. */
export function StandaloneBrief({ id }: { id: string }) {
  return parsePaper(id).ok ? <Standalone id={id} /> : null;
}

function Standalone({ id }: { id: string }) {
  const s = useBrief(id);
  return (
    <section style={{ padding: "0 28px 36px" }} data-standalone-brief>
      <div className="cap" style={{ margin: "8px 0 10px" }}>BRIEF · FROM THE PAPER ITSELF, NO GRAPH NEEDED</div>
      <BriefPanel s={s} />
    </section>
  );
}
