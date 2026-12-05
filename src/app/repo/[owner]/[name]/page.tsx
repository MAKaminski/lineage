import type { Metadata } from "next";
import { RepoLoader } from "@/components/RepoLoader";

type Props = { params: Promise<{ owner: string; name: string }> };

const full = async (params: Props["params"]) => { const { owner, name } = await params; return `${decodeURIComponent(owner)}/${decodeURIComponent(name)}`; };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const repo = await full(params);
  return { title: `${repo} — the papers behind the code · lineage`, description: `The arXiv papers ${repo} cites, each drawn as a git-style lineage of the ideas it builds on.`, alternates: { canonical: `/repo/${repo}` } };
}

/** /repo/[owner]/[name] — GitHub repo → the papers it cites, each with its lineage graph (FE.repo.render). */
export default async function Page({ params }: Props) {
  return <RepoLoader repo={await full(params)} />;
}
