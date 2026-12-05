import type { Metadata } from "next";
import { PaperLoader } from "@/components/PaperLoader";
import { BadId } from "@/components/States";
import { idFromSegments, parsePaper } from "@/lib/parse";

type Props = { params: Promise<{ doi: string[] }> };

/**
 * /doi/[...doi] (OPP-2.1): host swap for DOIs (doi.org/10.x/y → lineage-graph.vercel.app/doi/10.x/y).
 * The API resolves the DOI to the paper's arXiv or S2 key; the loader then replaces the URL with /abs or /paper.
 */
export const dynamicParams = true;
export function generateStaticParams() { return []; }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = parsePaper(`doi:${idFromSegments((await params).doi)}`);
  return p.ok ? { title: `DOI ${p.id} — lineage`, description: "The idea branches that merged into this paper." } : { title: "Not a DOI" };
}

export default async function Page({ params }: Props) {
  const raw = idFromSegments((await params).doi);
  const p = parsePaper(`doi:${raw}`);
  if (!p.ok) return <BadId raw={raw} message={`"${raw}" is not a DOI. DOIs look like 10.1162/neco.1997.9.8.1735.`} />;
  return <PaperLoader id={p.key} />;
}
