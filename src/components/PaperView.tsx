"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toAscii } from "@/lib/ascii";
import { replayStops } from "@/lib/layout";
import type { Graph, Primary } from "@/lib/schema";
import { arxivLink, paperLink } from "@/lib/site";
import { BriefPanel, BriefStrip, useBrief } from "./BriefPanel";
import { GitGraph } from "./GitGraph";
import { Blame, CommitLog, MiniStakes, RefFlow, ShowPanel, Stakes, StatTicker } from "./Panels";
import { useCommands } from "./Providers";
import { Footer, Header } from "./Shell";
import { idLabel, nodeKey, pathOfKey } from "@/lib/parse";
import { track } from "@/lib/analytics";

export type Tab = "graph" | "blame" | "stakes" | "brief";
const TABS: [Tab, string, string][] = [["graph", "log --graph", "paper.map"], ["blame", "blame", "paper.blame"], ["stakes", "stakes", "paper.stakes"], ["brief", "brief", "paper.brief"]];
const FILTERS: (Primary | null)[] = [null, "methodology", "result", "background", "untyped"];

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** FE.paper.render */
export function PaperView({ g, initialTab = "graph" }: { g: Graph; initialTab?: Tab }) {
  const router = useRouter();
  const { register, toast } = useCommands();
  const [tab, setTabState] = useState<Tab>(initialTab);
  const brief = useBrief(g.head.key);
  const rows = useMemo(() => g.nodes.filter((n) => !n.kind).sort((a, b) => (b.year ?? -1) - (a.year ?? -1) || b.points - a.points), [g]);
  const skipped = useMemo(() => g.nodes.filter((n) => n.kind), [g]);
  const [sel, setSel] = useState<string | null>(() => [...g.nodes].sort((a, b) => b.points - a.points || (b.citationCount ?? 0) - (a.citationCount ?? 0))[0]?.id ?? null);
  const [hov, setHov] = useState<string | null>(null);
  const [showMerges, setShowMerges] = useState(() => g.merges.length > 0 && g.merges.length <= 60);
  const [filter, setFilter] = useState<Primary | null>(null);
  const years = useMemo(() => [...new Set(g.nodes.filter((n) => n.plotted).map((n) => n.year as number))].sort((a, b) => a - b), [g]);
  const stops = useMemo(() => replayStops(years), [years]);
  const [cut, setCut] = useState<number | null>(null); // null = HEAD (all)
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);
  useEffect(() => {
    track("paper_viewed", { paper_key: g.head.key, title: g.head.title, source: g.meta.source, refs: g.stats.refs, branches: g.branches.length, people: g.people.length });
  }, [g]);
  useEffect(() => {
    // Pages are static, so ?tab= is read after hydration (external state → callback).
    const raf = requestAnimationFrame(() => {
      const t = new URLSearchParams(window.location.search).get("tab");
      if (t === "blame" || t === "stakes" || t === "brief") setTabState(t);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === "graph") u.searchParams.delete("tab"); else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  }, []);

  const checkout = useCallback((key: string) => router.push(pathOfKey(key)), [router]);
  const node = g.nodes.find((n) => n.id === sel);

  const replay = useCallback(() => {
    clearInterval(timer.current);
    setTab("graph");
    if (reducedMotion() || years.length === 0) { setCut(null); return; }
    let i = 0;
    setCut(years[0]);
    const step = Math.max(250, Math.min(750, 6000 / years.length));
    timer.current = setInterval(() => {
      i++;
      if (i >= years.length) { clearInterval(timer.current); setCut(null); return; }
      setCut(years[i]);
    }, step);
  }, [years, setTab]);

  const move = useCallback((d: 1 | -1) => {
    const i = rows.findIndex((n) => n.id === sel);
    const next = rows[Math.min(rows.length - 1, Math.max(0, (i < 0 ? 0 : i) + d))];
    if (next) {
      setSel(next.id);
      document.querySelector(`[data-commit="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: "nearest" });
    }
  }, [rows, sel]);

  const copy = useCallback(async (text: string, msg: string) => {
    try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("Copy failed — select and copy manually"); }
  }, [toast]);

  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Signals that keyboard handlers are registered (used by e2e tests instead of sleeps).
    rootRef.current?.setAttribute("data-ready", "true");
  }, []);

  useEffect(() => register({
    "paper.map": () => setTab("graph"),
    "paper.blame": () => setTab("blame"),
    "paper.stakes": () => setTab("stakes"),
    "paper.brief": () => setTab("brief"),
    "paper.checkout": () => { const k = node && nodeKey(node); if (k) checkout(k); else toast("This commit has no Semantic Scholar record to open"); },
    "view.replay": replay,
    "view.next": () => move(1),
    "view.prev": () => move(-1),
    "view.open": () => { if (node) window.open(node.arxivId ? arxivLink(node.arxivId) : paperLink(node.resolved ? node.id : null), "_blank", "noopener"); },
    "view.merges": () => {
      if (g.meta.branchMode === "lanes") return toast("Merges need the citation links, which are unavailable in lanes mode");
      if (!g.merges.length) return toast("No cross-branch citations — every branch is independent at depth 1");
      setShowMerges((v) => { toast(v ? "merges hidden" : `${g.merges.length} merges shown`); return !v; });
    },
    "view.filter": () => setFilter((f) => { const n = FILTERS[(FILTERS.indexOf(f) + 1) % FILTERS.length]; toast(`filter: ${n ?? "all"}`); return n; }),
    "view.ascii": () => copy(toAscii(g), "ASCII graph copied"),
    "view.share": () => copy(window.location.href, "Link copied"),
    "view.card": () => window.open(`/api/og/${g.head.key}`, "_blank", "noopener"),
    "view.export": () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(brief.status === "ready" ? { ...g, brief: brief.brief } : g, null, 1)], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: `lineage-${g.head.key.replace(/[/:]/g, "_")}.json` });
      a.click();
      URL.revokeObjectURL(url);
    },
  }), [register, setTab, node, checkout, replay, move, copy, g, toast, brief]);

  const { run } = useCommands();
  const date = g.head.publicationDate ? new Date(g.head.publicationDate + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : g.head.year;
  const allUntyped = g.nodes.length > 0 && g.nodes.every((n) => n.primary === "untyped");

  return (
    <div ref={rootRef} data-paper-view style={{ minHeight: "100vh" }}>
      <Header initial={g.head.arxivId ? `arxiv.org/abs/${g.head.arxivId}` : g.head.key}>
        <button className="btn" onClick={() => run("view.ascii")}>Copy ASCII graph</button>
        <button className="btn" onClick={() => run("view.card")}>Share card</button>
      </Header>

      <section className="titlebar">
        <div style={{ maxWidth: 860 }}>
          <div className="mono mu" style={{ fontSize: 12.5 }}>
            <span className="headtag">HEAD</span> {idLabel(g.head)} · {date} · {g.head.authors.length} authors
            {g.meta.source === "seed" && <> · <span style={{ color: "var(--hash)" }}>pre-built seed</span></>}
          </div>
          <h1 className="h1">{g.head.title}</h1>
          <div className="mu" style={{ fontSize: 13.5 }}>{g.head.authors.slice(0, 40).map((a) => a.name).join(", ")}{g.head.authors.length > 40 ? ` +${g.head.authors.length - 40} more` : ""}</div>
        </div>
        <nav aria-label="Views" className="tabs" role="tablist">
          {TABS.map(([t, label]) => (
            <button key={t} className="tab" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{label}</button>
          ))}
        </nav>
      </section>

      {g.stats.resolved < g.stats.refs && (
        <div className="banner" role="status">{g.stats.resolved} of {g.stats.refs} references resolved. The rest are listed in the log as “detached” and counted in the stats.</div>
      )}
      {g.meta.branchMode === "lanes" && <div className="banner" role="status">Branch assignment was throttled upstream, so lanes show citation type. Reload in a few minutes for branches.</div>}
      {g.meta.refSource === "openalex" && <div className="banner" role="status">Semantic Scholar has no references for this paper, so they come from <b>OpenAlex</b>. OpenAlex records no citing sentences or citation types: every reference is <b>untyped</b> and scores 1 point. Branches still come from how the references cite each other.</div>}
      {allUntyped && g.meta.refSource !== "openalex" && <div className="banner" role="status">Semantic Scholar hasn&apos;t labeled this paper&apos;s citations yet, so every reference is <b>untyped</b>. Branches still come from how the references cite each other.</div>}

      {tab !== "brief" && <BriefStrip s={brief} onOpen={() => setTab("brief")} />}

      <StatTicker g={g} />

      <main className="main">
        <div className="col">
          {tab === "graph" && (
            <>
              <div className="panel graph">
                <GitGraph g={g} sel={sel} hov={hov} cutYear={cut} filter={filter} showMerges={showMerges} onPick={setSel} onHover={setHov} onCheckout={checkout} />
                <div className="toolbar">
                  <button className="btn btn-ac" onClick={replay} style={{ minHeight: 36 }}>▶ Replay history</button>
                  <button className="btn" style={{ minHeight: 36 }} aria-pressed={showMerges} data-merge-toggle disabled={g.meta.branchMode === "lanes" || !g.merges.length}
                    title={g.meta.branchMode === "lanes" ? "Merges need the citation links, which are unavailable in lanes mode" : !g.merges.length ? "No cross-branch citations — every branch is independent at depth 1" : "Every other earlier reference a paper cites, drawn dashed (m)"}
                    onClick={() => run("view.merges")}>{showMerges ? "hide" : "show"} {g.merges.length} merges <span className="mu">m</span></button>
                  {stops.map((y) => (
                    <button key={y} className="yr" aria-pressed={cut !== null && cut >= y && (stops[stops.indexOf(y) + 1] === undefined || cut < stops[stops.indexOf(y) + 1])} onClick={() => { clearInterval(timer.current); setCut(y); }}>{y}</button>
                  ))}
                  <button className="yr" aria-pressed={cut === null} onClick={() => { clearInterval(timer.current); setCut(null); }}>HEAD</button>
                  <span style={{ marginLeft: "auto" }} className="mu">hover a commit to trace its branch · big dot = influential</span>
                </div>
                <div className="toolbar" style={{ borderTop: 0, paddingTop: 8 }} role="group" aria-label="Filter by citation type">
                  <span className="mu">type:</span>
                  {FILTERS.map((f) => (
                    <button key={f ?? "all"} className="chipbtn" aria-pressed={filter === f} onClick={() => setFilter(f)} style={f ? { color: `var(--t-${f})` } : undefined}>{f ?? "all"}</button>
                  ))}
                </div>
              </div>
              <CommitLog g={g} rows={[...rows, ...skipped]} sel={sel} onPick={setSel} onCheckout={checkout} />
            </>
          )}
          {tab === "blame" && <Blame g={g} />}
          {tab === "stakes" && <Stakes g={g} />}
          {tab === "brief" && <BriefPanel s={brief} />}
        </div>
        <aside className="aside">
          <ShowPanel g={g} n={node} onCheckout={checkout} />
          <MiniStakes g={g} />
          <RefFlow g={g} />
          <div className="panel mono" style={{ padding: "14px 16px", fontSize: 11.5, lineHeight: 1.45, color: "var(--mu)" }}>
            <div className="cap" style={{ marginBottom: 8 }}>COPY AS ASCII · PASTE INTO SLACK OR HN</div>
            <pre className="ascii">{toAscii(g)}</pre>
          </div>
        </aside>
      </main>
      <Footer />
    </div>
  );
}
