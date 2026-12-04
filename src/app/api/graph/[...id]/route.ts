import { idFromSegments } from "@/lib/parse";
import { serveGraph } from "@/lib/serve-graph";

export const maxDuration = 25; // hard cap (SPEC)

/** GET /api/graph/[id]?depth=1 → Graph (MW.graph.build). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string[] }> }) {
  const raw = idFromSegments((await params).id);
  const r = await serveGraph(raw, new URL(req.url).searchParams.get("depth"));
  if (r.ok) return Response.json(r.graph, { headers: { "cache-control": r.cache } });
  return Response.json(r.error, { status: r.status, headers: { "cache-control": r.cache, ...r.headers } });
}
