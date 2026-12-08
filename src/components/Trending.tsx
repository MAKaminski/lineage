import Link from "next/link";
import type { HighlightItem, Highlights } from "@/lib/schema";

/**
 * FE.highlights.render (ADR 0013): the #trending section on /. Server component, 0 KB client JS.
 * States: ok (all lists), partial (some lists empty), empty / off (nothing yet), unavailable (one muted line).
 */
export function Trending({ h }: { h: Highlights }) {
  const lists: [string, string, HighlightItem[]][] = [
    ["papers", "Papers people are looking up", h.papers],
    ["authors", "Authors", h.authors],
    ["repos", "Repos", h.repos],
  ];
  const shown = lists.filter(([, , items]) => items.length);
  return (
    <section id="trending" aria-labelledby="trending-h" style={{ marginTop: 48 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 4 }}>
        <h2 id="trending-h" style={{ fontSize: 20, margin: 0, fontWeight: 600 }}>Trending this week</h2>
        <span className="mono mu" style={{ fontSize: 12.5 }}>
          <a href="/api/highlights" style={{ color: "var(--ac)" }}>JSON</a> · <span title="CLI">lineage highlights list</span>
        </span>
      </div>
      <p className="mono mu" style={{ fontSize: 12.5, margin: "0 0 14px" }}>
        {h.status === "ok" ? <>branch: trending/ · what people looked up, last 7 days · score = people + rise vs last week{h.generatedAt ? ` · updated ${h.generatedAt.slice(0, 10)}` : ""}</> : h.note}
      </p>
      {h.status === "ok" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }} data-testid="trending-lists">
          {shown.map(([k, title, items]) => (
            <div key={k} className="panel mono" style={{ padding: "8px 8px 6px", fontSize: 13, gridColumn: k === "papers" && shown.length > 1 ? "1 / -1" : undefined }}>
              <div className="mu" style={{ fontSize: 11.5, padding: "2px 10px 6px", textTransform: "uppercase", letterSpacing: ".06em" }}>{title}</div>
              {items.map((i, n) => <Row key={i.key} i={i} n={n} />)}
            </div>
          ))}
        </div>
      )}
      {h.status === "ok" && <p className="mono mu" style={{ fontSize: 11.5, margin: "8px 0 0" }}>Counts are distinct browsers and approximate. Only lookups that opened a real paper, author or repo are counted; typed text is never shown.</p>}
    </section>
  );
}

function Row({ i, n }: { i: HighlightItem; n: number }) {
  const d = i.isNew ? <span className="headtag" style={{ padding: "0 6px", fontSize: 11 }}>new</span>
    : i.people > i.prevPeople ? <span style={{ color: "var(--ac)" }}>↑{i.people - i.prevPeople}</span>
    : i.people < i.prevPeople ? <span className="mu">↓{i.prevPeople - i.people}</span>
    : <span className="mu">=</span>;
  return (
    <Link href={i.href} className="seedrow" style={{ minWidth: 0, padding: "9px 10px" }}>
      <span style={{ color: "var(--ac)", fontWeight: 700, width: 16, flex: "none" }}>{n + 1}</span>
      {i.kind === "paper" && <span className="tr-key" style={{ color: "var(--hash)", width: 104, flex: "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.key}</span>}
      <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: 14.5, fontWeight: 500, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.label}</span>
      <span className="mu" style={{ flex: "none" }}>{i.people} people</span>
      <span style={{ flex: "none", width: 42, textAlign: "right" }}>{d}</span>
    </Link>
  );
}
