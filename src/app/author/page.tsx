import type { Metadata } from "next";
import { AuthorSearch } from "@/components/AuthorLoader";

type Props = { searchParams: Promise<{ q?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = ((await searchParams).q ?? "").trim();
  return { title: q ? `${q} — author search · lineage` : "Author search · lineage", robots: { index: false } };
}

/** /author?q=<name> — pick the right person, then /author/[id]. */
export default async function Page({ searchParams }: Props) {
  const q = ((await searchParams).q ?? "").trim();
  return <AuthorSearch q={q} />;
}
