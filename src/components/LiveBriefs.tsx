"use client";

import { pathOfKey } from "@/lib/parse";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ago } from "@/lib/brief/ago";
import type { BriefIndexEntry } from "@/lib/brief/schema";

/** FE.briefs.live — home-page strip: the last papers someone briefed, live (polls /api/briefs every 30 s, ages tick every 15 s). */
export function LiveBriefs({ initial }: { initial: BriefIndexEntry[] }) {
  const [rows, setRows] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const pull = () => fetch("/api/briefs?limit=5").then((r) => (r.ok ? r.json() : null)).then((d) => d && setRows(d.briefs)).catch(() => {});
    pull();
    const a = setInterval(pull, 30_000);
    const b = setInterval(() => setNow(Date.now()), 15_000);
    return () => { clearInterval(a); clearInterval(b); };
  }, []);
  return (
    <section aria-labelledby="live-h" className="live" data-live-briefs>
      <div className="livehead">
        <h2 id="live-h"><span className="pulse" aria-hidden />Live: papers being briefed</h2>
        <Link href="/briefs" className="mono">all {rows.length ? "briefs" : ""} →</Link>
      </div>
      {rows.length === 0 ? (
        <p className="mono mu" style={{ margin: 0, fontSize: 13 }}>No briefs yet. Paste an arXiv link above and yours is first.</p>
      ) : (
        <ol>
          {rows.slice(0, 5).map((r, i) => (
            <li key={r.key} className={i === 0 ? "newest" : undefined}>
              <span className="mono mu when">{ago(r.generatedAt, now)}</span>
              <span className="mu">someone briefed</span>
              <Link href={`${pathOfKey(r.key)}?tab=brief`} className="t">{r.title}</Link>
              <span className="mono mu id">{r.key}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
