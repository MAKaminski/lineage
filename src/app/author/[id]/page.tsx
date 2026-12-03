import type { Metadata } from "next";
import { AuthorLoader } from "@/components/AuthorLoader";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = decodeURIComponent((await params).id).toUpperCase();
  return { title: `Author ${id} — timeline · lineage`, description: "Every paper this person wrote, on a timeline; arXiv papers open their own lineage graph.", alternates: { canonical: `/author/${id}` } };
}

/** /author/[id] — OpenAlex author id → timeline (FE.author.render). */
export default async function Page({ params }: Props) {
  return <AuthorLoader id={decodeURIComponent((await params).id).toUpperCase()} />;
}
