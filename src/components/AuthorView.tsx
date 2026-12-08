"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { track } from "@/lib/analytics";
import type { AuthorTimeline, AuthorWork, WorkType } from "@/lib/schema";
import { Footer, Header } from "./Shell";

/** FE.author.render (ADR 0004): a person's works as a timeline. Same shell, palette and row pattern as the paper view. */

const TYPES: { t: WorkType; label: string; color: string }[] = [
  { t: "article", label: "journal article", color: "var(--b0)" },
  { t: "preprint", label: "preprint", color: "var(--b1)" },
  { t: "conference", label: "conference", color: "var(--b2)" },
  { t: "thesis", label: "thesis", color: "var(--b3)" },
  { t: "book", label: "book", color: "var(--b5)" },
  { t: "other", label: "other", color: "var(--bm)" },
];
const COLOR = Object.fromEntries(TYPES.map((x) => [x.t, x.color])) as Record<WorkType, string>;
const LABEL = Object.fromEntries(TYPES.map((x) => [x.t, x.label])) as Record<WorkType, string>;

/** Year strip: one column per year from first to last, one dot per work, stacked, coloured by type. */
function YearStrip({ t, onPick }: { t: AuthorTimeline; onPick: (year: number) => void }) {
  const { firstYear, lastYear } = t.stats;
  if (firstYear === null || lastYear === null) return null;
  const span = lastYear - firstYear + 1;
  const maxN = Math.max(1, ...t.years.map((y) => y.count));
  const colW = Math.max(18, Math.min(48, 760 / span));
  const dot = Math.min(12, colW - 6);
  const H = maxN * (dot + 4) + 34;
  const W = span * colW;
  const byYear = new Map(t.years.map((y) => [y.year, y]));
  const ordered = (y: number) => TYPES.flatMap(({ t: ty }) => Array.from({ length: byYear.get(y)?.byType[ty] ?? 0 }, () => ty));
  return (
    <div style={{ padding: "4px 0" }}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: "block", maxWidth: W, height: "auto" }} role="img" aria-label={`Works per year, ${firstYear} to ${lastYear}`}>
        {Array.from({ length: span }, (_, i) => {
          const y = firstYear + i;
          const x = i * colW + colW / 2;
          const types = ordered(y);
          return (
            <g key={y} onClick={() => types.length && onPick(y)} style={{ cursor: types.length ? "pointer" : "default" }}>
              <line x1={x} x2={x} y1={0} y2={H - 26} stroke="var(--grid)" />
              {types.map((ty, k) => <circle key={k} cx={x} cy={H - 30 - k * (dot + 4) - dot / 2} r={dot / 2} fill={COLOR[ty]}><title>{`${y}: ${LABEL[ty]}`}</title></circle>)}
              {(i === 0 || i === span - 1 || y % (span > 24 ? 5 : span > 12 ? 2 : 1) === 0) && <text x={x} y={H - 8} textAnchor="middle" className="mono" fontSize="10.5" fill="var(--mu)">{y}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** OpenAlex stores year-only works as YYYY-01-01; show those as the year. */
export const shownDate = (w: Pick<AuthorWork, "date" | "year">) => (w.date && !w.date.endsWith("-01-01") ? w.date : w.year !== null ? String(w.year) : "—");

function Row({ w }: { w: AuthorWork }) {
  const ext = w.url ?? (w.doi ? `https://doi.org/${w.doi}` : null);
  return (
    <div className="mono" style={{ display: "flex", gap: 12, alignItems: "baseline", padding: "9px 0", borderBottom: "1px solid var(--line)", fontSize: 13, flexWrap: "wrap" }} data-work={w.id}>
      <span aria-hidden style={{ width: 10, height: 10, borderRadius: 5, background: COLOR[w.type], flex: "none", alignSelf: "center" }} />
      <span style={{ color: "var(--hash)", width: 84, flex: "none" }}>{shownDate(w)}</span>
      <span className="chip" style={{ fontSize: 11, padding: "1px 7px", borderRadius: 999, background: "var(--chip)", color: "var(--tx2)", flex: "none" }}>{LABEL[w.type]}</span>
      <span style={{ flex: "1 1 320px", minWidth: 0, fontFamily: "var(--font-geist-sans), sans-serif", fontSize: 14, color: "var(--tx)" }}>
        {w.arxivId ? <Link href={`/abs/${w.arxivId}`} title="Open this paper's lineage graph">{w.title}</Link> : ext ? <a href={ext} target="_blank" rel="noreferrer">{w.title}</a> : w.title}
        <span className="mu" style={{ display: "block", fontSize: 12.5, marginTop: 2 }}>
          {[w.venue, w.authorCount > 1 ? `author ${w.position ?? "?"} of ${w.authorCount}${w.coauthors.length ? ` · with ${w.coauthors.join(", ")}${w.authorCount - 1 > w.coauthors.length ? " …" : ""}` : ""}` : "sole author", w.citedBy ? `cited ${w.citedBy}` : null].filter(Boolean).join(" · ")}
        </span>
      </span>
      {w.arxivId && <Link href={`/abs/${w.arxivId}`} className="btn" style={{ minHeight: 30, padding: "4px 9px", fontSize: 12 }}>lineage ↵</Link>}
    </div>
  );
}

export function AuthorView({ t }: { t: AuthorTimeline }) {
  const [filter, setFilter] = useState<WorkType | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const shown = useMemo(() => t.works.filter((w) => (!filter || w.type === filter) && (year === null || w.year === year)), [t.works, filter, year]);
  const groups = useMemo(() => {
    const m = new Map<string, AuthorWork[]>();
    for (const w of shown) { const k = w.year === null ? "undated" : String(w.year); m.set(k, [...(m.get(k) ?? []), w]); }
    return [...m.entries()];
  }, [shown]);
  const a = t.author;
  useEffect(() => { track("author_timeline_viewed", { author_id: t.author.id, author_name: t.author.name, works: t.works.length }); }, [t]);
  const present = TYPES.filter(({ t: ty }) => t.works.some((w) => w.type === ty));
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Header initial={a.name} />
      <main style={{ flex: 1, padding: "20px 16px 40px", maxWidth: 1040, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
        <div className="cap">AUTHOR · TIMELINE</div>
        <h1 style={{ margin: "6px 0 4px", fontSize: 26 }}>{a.name}</h1>
        <div className="mu mono" style={{ fontSize: 12.5, display: "flex", gap: 14, flexWrap: "wrap" }}>
          {a.institution && <span>{a.institution}</span>}
          {a.orcid && <a href={`https://orcid.org/${a.orcid}`} target="_blank" rel="noreferrer">ORCID {a.orcid}</a>}
          <a href={`https://openalex.org/authors/${a.id}`} target="_blank" rel="noreferrer">OpenAlex {a.id}</a>
        </div>
        <div className="mono" style={{ margin: "14px 0 6px", fontSize: 13, color: "var(--tx2)" }}>
          {t.stats.works} works · {t.stats.firstYear ?? "?"}–{t.stats.lastYear ?? "?"} · {t.stats.onArxiv} on arXiv · cited {t.stats.citedBy} · {t.stats.coauthors} co-author{t.stats.coauthors === 1 ? "" : "s"}
        </div>
        {t.meta.truncated && <div className="banner" role="status" style={{ margin: "8px 0" }}>Showing the {t.stats.works} most recent works; this author has more.</div>}

        <section className="panel" style={{ padding: 16, marginTop: 12 }}>
          <YearStrip t={t} onPick={(y) => setYear((cur) => (cur === y ? null : y))} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            <button className="btn" aria-pressed={filter === null} onClick={() => setFilter(null)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>all</button>
            {present.map(({ t: ty, label, color }) => (
              <button key={ty} className="btn" aria-pressed={filter === ty} onClick={() => setFilter((f) => (f === ty ? null : ty))} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12, borderColor: filter === ty ? color : undefined }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: 4, background: color }} />{label}
              </button>
            ))}
            {year !== null && <button className="btn" onClick={() => setYear(null)} style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}>{year} ✕</button>}
          </div>
        </section>

        <section style={{ marginTop: 18 }} aria-label="Works, newest first">
          {groups.length === 0 && <div className="mu" style={{ padding: 20 }}>No works match this filter.</div>}
          {groups.map(([y, ws]) => (
            <div key={y} style={{ marginTop: 14 }}>
              <div className="cap" style={{ color: "var(--tx2)" }}>{y} · {ws.length}</div>
              {ws.map((w) => <Row key={w.id} w={w} />)}
            </div>
          ))}
        </section>
        <p className="mu" style={{ fontSize: 12.5, marginTop: 20 }}>Works from <a href="https://openalex.org">OpenAlex</a>. Papers with an arXiv id open their own lineage graph. Talks and unindexed reports do not appear.</p>
      </main>
      <Footer />
    </div>
  );
}
