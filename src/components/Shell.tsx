"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTheme } from "next-themes";
import { looksLikeName, parsePaper } from "@/lib/parse";
import { parseRepo } from "@/lib/repo";
import { track } from "@/lib/analytics";
import { useCommands } from "./Providers";

export function CommandBar({ initial = "", verb = "checkout", big = false }: { initial?: string; verb?: string; big?: boolean }) {
  const router = useRouter();
  const { openPalette } = useCommands();
  const [v, setV] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parsePaper(v);
    const repo = r.ok ? null : parseRepo(v);
    if (repo) { setErr(null); return router.push(`/repo/${repo.owner}/${repo.name}`); }
    if (!r.ok && looksLikeName(v)) { setErr(null); return router.push(`/author?q=${encodeURIComponent(v.trim())}`); }
    if (!r.ok) return setErr(r.error);
    setErr(null);
    router.push(r.path);
  };
  return (
    <form onSubmit={submit} style={{ flex: big ? "1 1 340px" : "1 1 420px", display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }} role="search">
      <label className="cmdbar" style={big ? { padding: "14px 16px", fontSize: 14, borderColor: "var(--line2)", boxShadow: "0 0 0 4px rgba(61,220,151,.07)", borderRadius: 10 } : undefined}>
        <span style={{ color: "var(--ac)" }}>$</span>
        <span>{big ? verb : `lineage ${verb}`}</span>
        <input value={v} onChange={(e) => setV(e.target.value)} aria-label="arXiv URL or id, DOI, author name or GitHub repo" placeholder="arxiv.org/abs/2605.15156, an author, or owner/repo" spellCheck={false} aria-invalid={!!err} aria-describedby={err ? "cmd-err" : undefined} />
        {big ? <span className="blink" aria-hidden style={{ width: 8, height: 18, background: "var(--ac)" }} /> : (
          <button type="button" className="kbd" onClick={openPalette} aria-label="Open command palette">⌘K</button>
        )}
      </label>
      {err && <div id="cmd-err" role="alert" className="mono" style={{ fontSize: 12.5, color: "var(--mu)" }}><span style={{ color: "var(--err)" }}>error:</span> {err.replace(/^error: /, "")}</div>}
      {big && <button type="submit" className="sr">Show lineage</button>}
    </form>
  );
}

export function ThemeButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const light = resolvedTheme === "light";
  return (
    <button className="btn" onClick={() => setTheme(light ? "dark" : "light")} aria-label="Toggle light or dark theme" suppressHydrationWarning>
      <span suppressHydrationWarning>{light ? "☾ Dark" : "☀ Light"}</span>
    </button>
  );
}

export function Header({ initial, children }: { initial?: string; children?: React.ReactNode }) {
  return (
    <header className="hdr">
      <Link href="/" className="logo"><b>◆</b> lineage</Link>
      <CommandBar initial={initial} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {children}
        <ThemeButton />
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="ftr">
      <span>
        Data from{" "}
        <a href="https://www.semanticscholar.org/?utm_source=api" target="_blank" rel="noreferrer">
          Semantic Scholar
        </a>
      </span>
      <span>·</span><span>not affiliated with arXiv</span>
      <span>·</span><Link href="/about">method &amp; limits</Link>
      <span>·</span><Link href="/publish">post your paper</Link>
      <span>·</span><a href="https://github.com/MAKaminski/lineage" target="_blank" rel="noreferrer" onClick={() => track("github_clicked", { from: "footer", path: location.pathname })}>source</a>
    </footer>
  );
}
