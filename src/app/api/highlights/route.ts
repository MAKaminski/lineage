import { readHighlights } from "@/lib/highlights";

/** GET /api/highlights → Highlights (ADR 0013). Reads the stored payload only; PostHog is never called here. */
export async function GET() {
  const h = await readHighlights();
  const cache = h.status === "unavailable" ? "public, s-maxage=300" : "public, s-maxage=3600, stale-while-revalidate=86400";
  return Response.json(h, { headers: { "Cache-Control": cache, "Access-Control-Allow-Origin": "*" } });
}
