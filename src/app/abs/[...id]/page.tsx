import type { Metadata } from "next";
import { seedGraphs } from "@/data/seeds";
import { idFromSegments, parseArxiv } from "@/lib/parse";
import { PaperView } from "@/components/PaperView";
import { PaperLoader } from "@/components/PaperLoader";
import { BadId } from "@/components/States";

type Props = { params: Promise<{ id: string[] }> };

// Static: seeds prerendered at build; other ids rendered once on demand and cached (ISR). Tab is read client-side.
export const dynamicParams = true;

export function generateStaticParams() {
  return Object.keys(seedGraphs).map((id) => ({ id: id.split("/") }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const raw = idFromSegments((await params).id);
  const p = parseArxiv(raw);
  if (!p.ok) return { title: "Not an arXiv id" };
  const seed = seedGraphs[p.id];
  const title = seed ? `${seed.head.title} — lineage` : `arXiv ${p.id} — lineage`;
  return {
    title,
    description: seed ? `${seed.stats.branches} idea branches, ${seed.stats.refs} references, top contributors and stakes for ${seed.head.title}.` : `The idea branches that merged into arXiv ${p.id}.`,
    alternates: { canonical: `/abs/${p.id}` },
    openGraph: { title, images: [`/api/og/${p.id}`] },
    twitter: { card: "summary_large_image", title, images: [`/api/og/${p.id}`] },
  };
}

export default async function Page({ params }: Props) {
  const raw = idFromSegments((await params).id);
  const p = parseArxiv(raw);
  if (!p.ok) return <BadId raw={raw} message={p.error} />;
  const seed = seedGraphs[p.id];
  if (seed) return <PaperView g={seed} />;
  return <PaperLoader id={p.id} />;
}
