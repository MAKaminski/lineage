"use client";

import { useCallback, useEffect, useState } from "react";
import type { Graph } from "@/lib/schema";
import { pathOfKey } from "@/lib/parse";
import { StandaloneBrief } from "./BriefPanel";
import { PaperView } from "./PaperView";
import { Empty, GenericError, Loading, UpstreamError } from "./States";
import { track } from "@/lib/analytics";

type S = { k: "loading" } | { k: "ready"; g: Graph } | { k: "empty" } | { k: "busy"; retryAfter: number } | { k: "error"; message: string };

async function fetchGraph(id: string): Promise<S> {
  try {
    const r = await fetch(`/api/graph/${id}`);
    if (r.ok) return { k: "ready", g: (await r.json()) as Graph };
    const body = (await r.json().catch(() => ({}))) as { message?: string; retryAfter?: number };
    if (r.status === 404) return { k: "empty" };
    if (r.status === 503) return { k: "busy", retryAfter: Math.min(30, body.retryAfter ?? (Number(r.headers.get("retry-after")) || 10)) };
    return { k: "error", message: body.message ?? `Request failed (${r.status}).` };
  } catch {
    return { k: "error", message: "Network error. Check your connection." };
  }
}

/** Client fetch for papers that are not seeds: GET /api/graph/[id] (CDN-cached). */
export function PaperLoader({ id }: { id: string }) {
  const [s, setS] = useState<S>({ k: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    fetchGraph(id).then((next) => { if (alive) setS(next); });
    return () => { alive = false; };
  }, [id, attempt]);
  // Only a DOI is an alias: it resolves server-side to an arXiv or S2 key, so show that canonical URL without a reload (OPP-2.1). arXiv and s2 keys are already canonical.
  useEffect(() => {
    if (s.k === "ready" && id.startsWith("doi:") && s.g.head.key !== id) window.history.replaceState(null, "", pathOfKey(s.g.head.key) + window.location.search);
  }, [s, id]);
  useEffect(() => {
    if (s.k === "empty" || s.k === "busy" || s.k === "error") track("paper_load_failed", { paper_key: id, state: s.k, ...(s.k === "error" ? { message: s.message } : {}) });
  }, [s, id]);
  const retry = useCallback(() => { setS({ k: "loading" }); setAttempt((a) => a + 1); }, []);

  if (s.k === "loading") return <Loading id={id} />;
  if (s.k === "empty") return <><Empty id={id} /><StandaloneBrief id={id} /></>;
  if (s.k === "busy") return <UpstreamError key={attempt} id={id} retryAfter={s.retryAfter} onRetry={retry} autoRetry={attempt === 0} />;
  if (s.k === "error") return <><GenericError id={id} message={s.message} onRetry={retry} /><StandaloneBrief id={id} /></>;
  if (s.g.nodes.length === 0) return <><Empty id={id} /><StandaloneBrief id={id} /></>;
  return <PaperView g={s.g} />;
}
