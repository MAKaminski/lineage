import { listBriefs } from "@/lib/brief/serve";

/** GET /api/briefs?limit=N → { total, briefs: BriefIndexEntry[] } newest first (MW.briefs.list). CORS * like /api/highlights. */
export async function GET(req: Request) {
  const limit = Number(new URL(req.url).searchParams.get("limit") ?? 500) || 500;
  const r = await listBriefs(limit);
  return Response.json(r, { headers: { "cache-control": "public, s-maxage=30, stale-while-revalidate=300", "access-control-allow-origin": "*" } });
}
