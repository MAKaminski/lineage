"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthorCandidate, AuthorTimeline } from "@/lib/schema";
import { AuthorView } from "./AuthorView";
import { Footer, Header } from "./Shell";

const Frame = ({ initial, children }: { initial: string; children: React.ReactNode }) => (
  <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
    <Header initial={initial} />
    <main style={{ flex: 1, padding: "24px 16px", maxWidth: 720, width: "100%", margin: "0 auto", boxSizing: "border-box" }}>{children}</main>
    <Footer />
  </div>
);

async function getJson<T>(url: string): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  try {
    const r = await fetch(url);
    const body = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, data: body as T } : { ok: false, status: r.status, message: (body as { message?: string }).message ?? `Request failed (${r.status}).` };
  } catch {
    return { ok: false, status: 0, message: "Network error. Check your connection." };
  }
}

/** /author?q=<name> → candidates. One match goes straight to the timeline. */
export function AuthorSearch({ q }: { q: string }) {
  const router = useRouter();
  const [s, setS] = useState<{ k: "loading" } | { k: "list"; c: AuthorCandidate[] } | { k: "error"; m: string }>({ k: "loading" });
  useEffect(() => {
    let alive = true;
    getJson<AuthorCandidate[]>(`/api/author/search?q=${encodeURIComponent(q)}`).then((r) => {
      if (!alive) return;
      if (!r.ok) return setS({ k: "error", m: r.message });
      if (r.data.length === 1) return router.replace(`/author/${r.data[0].id}`);
      setS({ k: "list", c: r.data });
    });
    return () => { alive = false; };
  }, [q, router]);
  return (
    <Frame initial={q}>
      <div className="cap">AUTHOR · SEARCH</div>
      <h1 style={{ fontSize: 22, margin: "6px 0 14px" }}>{q}</h1>
      {s.k === "loading" && <div className="mono mu" aria-live="polite">searching OpenAlex…</div>}
      {s.k === "error" && <div className="mono" role="alert"><span style={{ color: "var(--err)" }}>error:</span> {s.m}</div>}
      {s.k === "list" && s.c.length === 0 && <div className="mu">No author found with that name. Try the full name as it appears on papers.</div>}
      {s.k === "list" && s.c.length > 1 && <div className="mu" style={{ fontSize: 13, marginBottom: 8 }}>{s.c.length} people match. Pick one:</div>}
      {s.k === "list" && s.c.map((c) => (
        <Link key={c.id} href={`/author/${c.id}`} className="panel" style={{ display: "block", padding: 14, marginBottom: 8, textDecoration: "none", color: "var(--tx)" }}>
          <b>{c.name}</b>
          <div className="mu mono" style={{ fontSize: 12.5, marginTop: 4 }}>{[c.institution, `${c.works} works`, `cited ${c.citedBy}`, c.orcid ? `ORCID ${c.orcid}` : null].filter(Boolean).join(" · ")}</div>
        </Link>
      ))}
    </Frame>
  );
}

/** /author/[id] → AuthorTimeline. */
export function AuthorLoader({ id }: { id: string }) {
  const [s, setS] = useState<{ k: "loading" } | { k: "ready"; t: AuthorTimeline } | { k: "error"; m: string; status: number }>({ k: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    getJson<AuthorTimeline>(`/api/author/${id}`).then((r) => { if (alive) setS(r.ok ? { k: "ready", t: r.data } : { k: "error", m: r.message, status: r.status }); });
    return () => { alive = false; };
  }, [id, attempt]);
  if (s.k === "ready") return <AuthorView t={s.t} />;
  return (
    <Frame initial="">
      <div className="cap">AUTHOR · TIMELINE</div>
      {s.k === "loading" && <div className="mono mu" style={{ marginTop: 10 }} aria-live="polite">$ lineage author timeline {id}<br />fetching works from OpenAlex…</div>}
      {s.k === "error" && (
        <div style={{ marginTop: 10 }}>
          <div className="mono" role="alert"><span style={{ color: "var(--err)" }}>error:</span> {s.m}</div>
          {s.status !== 404 && s.status !== 400 && <button className="btn" style={{ marginTop: 10 }} onClick={() => { setS({ k: "loading" }); setAttempt((a) => a + 1); }}>retry</button>}
        </div>
      )}
    </Frame>
  );
}
