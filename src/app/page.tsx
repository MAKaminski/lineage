import Link from "next/link";
import { seedIndex } from "@/data/seeds";
import { CommandBar, Footer, ThemeButton } from "@/components/Shell";
import { PaletteHint } from "@/components/PaletteHint";
import { SITE } from "@/lib/site";
import { TourVideo, TOUR_SRC, TOUR_SECONDS } from "@/components/TourVideo";
import { Trending } from "@/components/Trending";
import { readHighlights } from "@/lib/highlights";
import { LiveBriefs } from "@/components/LiveBriefs";
import { listBriefs } from "@/lib/brief/serve";

/** ISR: re-read the stored highlights at most hourly (ADR 0013 H7). */
export const revalidate = 3600;

const SHOWS: Record<string, string> = {
  "1706.03762": "the root: a dense blame",
  "2005.11401": "memory outside the weights",
  "2106.09685": "changing weights cheaply",
  "2202.05262": "editing what a model knows",
  "2605.15156": "brand new: ancestry is the story",
};
const FEATURES: [string, string, string][] = [
  ["log --graph", "var(--b0)", "Idea branches on a time axis, merging into the paper. Hit replay and watch it grow."],
  ["blame", "var(--b2)", "The people the lineage traces back to, ranked, with the math shown."],
  ["stakes", "var(--b3)", "A cap table of ideas: what share of the paper each branch owns."],
  ["checkout", "var(--b1)", "Click any ancestor to re-root on it. Keep walking back to the origin."],
];
const BOOKMARKLET = `javascript:location.href=location.href.replace(/^https?:\\/\\/(www\\.)?arxiv\\.org/,'https://${SITE.host}')`;

export default async function Landing() {
  const highlights = await readHighlights();
  const recent = (await listBriefs(5)).briefs;
  const seeds = [...seedIndex].reverse(); // newest first, like git log
  return (
    <div className="land">
      <header className="hdr" style={{ borderBottom: 0, justifyContent: "space-between" }}>
        <span className="logo"><b>◆</b> lineage</span>
        <nav className="mono" style={{ display: "flex", gap: 18, alignItems: "center", fontSize: 13.5 }}>
          <Link href="/briefs" className="mu" style={{ textDecoration: "none" }}>briefs</Link>
          <Link href="/about" className="mu" style={{ textDecoration: "none" }}>how it works</Link>
          <a href={SITE.repo} style={{ color: "var(--tx)", textDecoration: "none" }}>GitHub ★</a>
          <PaletteHint />
          <ThemeButton />
        </nav>
      </header>

      <main style={{ maxWidth: 1240, margin: "0 auto", padding: "40px 28px 56px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 40, alignItems: "center" }}>
          <div style={{ flex: "1 1 480px", minWidth: 0 }}>
            <div className="mono" style={{ fontSize: 12.5, color: "var(--ac)", marginBottom: 14 }}>$ git log --graph, but for research</div>
            <h1 style={{ fontSize: "clamp(38px, 6vw, 60px)", lineHeight: 1.02, letterSpacing: "-0.03em", fontWeight: 700, margin: "0 0 18px" }}>Every paper has a commit history.</h1>
            <p style={{ fontSize: 18, lineHeight: 1.5, color: "var(--tx2)", margin: "0 0 28px", maxWidth: 520 }}>
              Paste an arXiv link. See the idea branches that merged into it, who wrote them, and how much of the paper each one owns.
            </p>
            <CommandBar big initial="arxiv.org/abs/2605.15156" />
            <p className="mono mu" style={{ fontSize: 12.5, margin: "16px 0 0", lineHeight: 1.7 }}>
              or edit any paper URL:<br />
              <span style={{ color: "var(--err)", textDecoration: "line-through" }}>arxiv.org</span>
              <span style={{ color: "var(--ac)" }}> {SITE.host}</span>
              <span style={{ color: "var(--tx)" }}>/abs/2605.15156</span>
            </p>
            <p className="mono mu" style={{ fontSize: 12.5, margin: "12px 0 0" }}>
              or drag to your bookmarks bar:{" "}
              <a href={BOOKMARKLET} className="btn" style={{ minHeight: 30, padding: "4px 10px" }} title="Click on any arxiv.org page to open its lineage">◆ View lineage</a>
            </p>
            <p className="mono" style={{ fontSize: 12.5, margin: "12px 0 0" }}>
              <a href="#tour" style={{ color: "var(--ac)" }}>▶ watch the {TOUR_SECONDS}-second tour</a>
            </p>
          </div>
          <HeroGraph />
        </div>

        <LiveBriefs initial={recent} />

        <section id="tour" aria-labelledby="tour-h" style={{ marginTop: 56 }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
            <h2 id="tour-h" style={{ fontSize: 20, margin: 0, fontWeight: 600 }}>The {TOUR_SECONDS}-second tour</h2>
            <span className="mono mu" style={{ fontSize: 12.5 }}>sound on · captions on · <a href={TOUR_SRC} style={{ color: "var(--ac)" }}>open the mp4</a></span>
          </div>
          <div className="panel" style={{ padding: 8, borderRadius: 14, boxShadow: "0 30px 80px rgba(0,0,0,.35)" }}>
            <TourVideo />
          </div>
          <p className="mono mu" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
            Recorded on the live site: Attention Is All You Need, then Ashish Vaswani&apos;s timeline, then Image Transformer. Narration and music generated for this video.
          </p>
        </section>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 1, background: "var(--line)", border: "1px solid var(--line)", borderRadius: 12, overflow: "hidden", marginTop: 56 }}>
          {FEATURES.map(([k, c, d]) => (
            <div key={k} style={{ background: "var(--panel)", padding: "18px 20px" }}>
              <div className="mono" style={{ fontSize: 13, color: c, marginBottom: 6 }}>{k}</div>
              <div style={{ fontSize: 14, lineHeight: 1.5, color: "var(--tx2)" }}>{d}</div>
            </div>
          ))}
        </div>

        <Trending h={highlights} />

        <h2 id="seeds" style={{ fontSize: 20, margin: "48px 0 4px", fontWeight: 600 }}>Start with a mapped history</h2>
        <p className="mono mu" style={{ fontSize: 12.5, margin: "0 0 14px" }}>branch: memory/ · how language models learned to remember</p>
        <div className="panel mono" style={{ padding: "6px 8px", fontSize: 13, overflowX: "auto" }}>
          {seeds.map((s) => (
            <Link key={s.arxivId} href={`/abs/${s.arxivId}`} className="seedrow">
              <span style={{ color: "var(--ac)", fontWeight: 700 }}>*</span>
              <span style={{ color: "var(--hash)", width: 92, flex: "none" }}>{s.arxivId}</span>
              <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: 15, fontWeight: 500, flex: 1 }}>{s.title}</span>
              <span className="mu" style={{ flex: 1 }}>{SHOWS[s.arxivId]}</span>
              <span className="mu">{s.year}</span>
            </Link>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}

function HeroGraph() {
  return (
    <div className="panel" style={{ flex: "1 1 520px", minWidth: 0, borderRadius: 14, padding: "14px 16px 8px", boxShadow: "0 30px 80px rgba(0,0,0,.35)" }}>
      <div className="mono mu" style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 4 }}>
        <span><span className="headtag" style={{ padding: "0 6px" }}>HEAD</span> MeMo: Memory as a Model</span>
        <span>the memory lineage</span>
      </div>
      <svg viewBox="0 0 600 330" role="img" aria-label="Animated preview: colored idea branches drawing themselves and merging into one paper" style={{ width: "100%", height: "auto", display: "block" }}>
        <g fill="none" strokeWidth="3" strokeLinecap="round">
          <path className="draw" d="M40,50 H440 C490,50 490,165 540,165" style={{ stroke: "var(--b0)" }} />
          <path className="draw d2" d="M40,50 C70,50 70,108 100,108 H440 C485,108 490,165 540,165" style={{ stroke: "var(--b2)" }} />
          <path className="draw d3" d="M150,165 H540" style={{ stroke: "var(--b1)" }} />
          <path className="draw d4" d="M210,50 C240,50 240,222 270,222 H440 C485,222 490,165 540,165" style={{ stroke: "var(--b3)" }} />
          <path className="draw d5" d="M40,280 H440 C490,280 490,165 540,165" style={{ stroke: "var(--bm)" }} strokeWidth="1.5" />
        </g>
        <g className="pop mono" fontSize="10.5">
          <g style={{ fill: "var(--panel)" }} strokeWidth="2.5">
            <circle cx="40" cy="50" r="7" style={{ stroke: "var(--b0)" }} /><circle cx="210" cy="50" r="5.5" style={{ stroke: "var(--b0)" }} />
            <circle cx="260" cy="108" r="7" style={{ stroke: "var(--b2)" }} /><circle cx="150" cy="165" r="5.5" style={{ stroke: "var(--b1)" }} />
            <circle cx="210" cy="165" r="7" style={{ stroke: "var(--b1)" }} /><circle cx="320" cy="222" r="7" style={{ stroke: "var(--b3)" }} />
            <circle cx="370" cy="222" r="5.5" style={{ stroke: "var(--b3)" }} /><circle cx="40" cy="280" r="5.5" style={{ stroke: "var(--bm)" }} />
          </g>
          <circle cx="540" cy="165" r="20" style={{ fill: "var(--ac)" }} fillOpacity=".18" /><circle cx="540" cy="165" r="11" style={{ fill: "var(--ac)" }} />
          <g style={{ fill: "var(--tx)", fontFamily: "var(--font-geist-sans)" }} fontSize="12" fontWeight="600">
            <text x="40" y="34">Attention</text><text x="246" y="92">LoRA</text><text x="200" y="150">RAG</text><text x="304" y="206">ROME</text><text x="526" y="132">MeMo</text>
          </g>
          <g style={{ fill: "var(--mu)" }}><text x="40" y="318">2017</text><text x="200" y="318">2020</text><text x="306" y="318">2022</text><text x="524" y="318">2026</text></g>
        </g>
      </svg>
    </div>
  );
}
