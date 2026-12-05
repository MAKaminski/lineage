import { ImageResponse } from "next/og";
import { idFromSegments, idLabel, parsePaper } from "@/lib/parse";
import type { Graph } from "@/lib/schema";
import { SITE } from "@/lib/site";

const COLORS = ["#5B9DFF", "#3DDC97", "#B18CFF", "#FFA657", "#FF7B9C", "#56D4DD"];
const col = (i: number) => (i < 0 ? "#7D8794" : COLORS[i % 6]);

/** MW.og.render — share card. Reads the graph through the CDN (/api/graph), never rebuilds it (D12). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string[] }> }) {
  const p = parsePaper(idFromSegments((await params).id));
  let g: Graph | null = null;
  if (p.ok) {
    try {
      const r = await fetch(new URL(`/api/graph/${p.key}`, req.url), { signal: AbortSignal.timeout(20000) });
      if (r.ok) g = (await r.json()) as Graph;
    } catch { /* generic card below */ }
  }
  const branches = g ? g.branches : [];
  const img = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#0B0D10", color: "#E6E9EE", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", fontSize: 26, color: "#8A93A0" }}>
          <span style={{ color: "#3DDC97", marginRight: 10 }}>◆</span> lineage · git log --graph for papers
        </div>
        <div style={{ display: "flex", marginTop: 40, fontSize: 22, color: "#8A93A0" }}>
          <span style={{ background: "#3DDC97", color: "#06110C", padding: "2px 10px", borderRadius: 6, marginRight: 12, fontWeight: 700 }}>HEAD</span>
          {g ? idLabel(g.head) : p.ok ? p.id : ""}{g?.head.year ? ` · ${g.head.year}` : ""}
        </div>
        <div style={{ display: "flex", fontSize: 54, fontWeight: 700, marginTop: 14, lineHeight: 1.1 }}>{g ? g.head.title.slice(0, 90) : "Every paper has a commit history."}</div>
        {g && (
          <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
            <div style={{ display: "flex", height: 34, borderRadius: 8, overflow: "hidden" }}>
              {branches.map((b) => <div key={b.id} style={{ display: "flex", flexGrow: Math.max(1, b.points), background: col(b.color), marginRight: 3 }} />)}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", marginTop: 16, fontSize: 22, color: "#A9B1BC" }}>
              {branches.slice(0, 7).map((b) => (
                <span key={b.id} style={{ display: "flex", alignItems: "center", marginRight: 26 }}>
                  <span style={{ width: 14, height: 14, borderRadius: 3, background: col(b.color), marginRight: 8 }} />{b.name} {(b.stake * 100).toFixed(0)}%
                </span>
              ))}
            </div>
            <div style={{ display: "flex", marginTop: 18, fontSize: 20, color: "#8A93A0" }}>
              {g.stats.refs} references · {g.stats.branches} branches · HHI {g.stats.hhi.toFixed(2)} · {SITE.host} · data: Semantic Scholar
            </div>
          </div>
        )}
      </div>
    ),
    { width: 1200, height: 630 },
  );
  img.headers.set("cache-control", g ? "public, s-maxage=2592000, stale-while-revalidate=604800" : "public, s-maxage=300");
  return img;
}
