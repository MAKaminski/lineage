import type { Metadata } from "next";
import { PaperLoader } from "@/components/PaperLoader";
import { BadId } from "@/components/States";
import { parsePaper } from "@/lib/parse";

type Props = { params: Promise<{ id: string }> };

/** /paper/[s2Id] (OPP-2.1): a paper that is not on arXiv, opened by its Semantic Scholar id. Same view as /abs/[id]. */
export const dynamicParams = true;
export function generateStaticParams() { return []; }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = parsePaper(`s2:${decodeURIComponent((await params).id)}`);
  if (!p.ok) return { title: "Not a Semantic Scholar id" };
  return { title: `Semantic Scholar ${p.id.slice(0, 7)} — lineage`, description: "The idea branches that merged into this paper.", alternates: { canonical: p.path }, openGraph: { images: [`/api/og/${p.key}`] }, twitter: { card: "summary_large_image", images: [`/api/og/${p.key}`] } };
}

export default async function Page({ params }: Props) {
  const raw = decodeURIComponent((await params).id);
  const p = parsePaper(`s2:${raw}`);
  if (!p.ok) return <BadId raw={raw} message={`"${raw}" is not a Semantic Scholar paper id (40 hex characters).`} />;
  return <PaperLoader id={p.key} />;
}
