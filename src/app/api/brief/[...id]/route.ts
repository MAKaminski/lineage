import { after } from "next/server";
import { serveBrief } from "@/lib/brief/serve";
import { idFromSegments } from "@/lib/parse";

export const maxDuration = 120; // one Sonnet call writes ~2–3K tokens (est. 30–40 s, timeout 50 s) + finding and fetching the text

/** GET /api/brief/[id] → Brief (MW.brief.serve). Stored briefs return at $0; a first lookup generates one, within the daily cap. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string[] }> }) {
  const r = await serveBrief(idFromSegments((await params).id), { later: after });
  if (r.ok) return Response.json(r.brief, { headers: { "cache-control": r.cache } });
  return Response.json(r.error, { status: r.status, headers: { "cache-control": r.cache, ...(r.error.retryAfter ? { "retry-after": String(r.error.retryAfter) } : {}) } });
}
