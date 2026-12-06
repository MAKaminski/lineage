import type { Metadata } from "next";
import { PublishGuide } from "@/components/PublishGuide";

export const metadata: Metadata = {
  title: "Post your paper",
  description: "A free checklist for putting a research paper out: where to post it, arXiv endorsement, a metadata checker, the next submission cutoff, and what to do once it's live.",
};

export default function Publish() {
  return <PublishGuide />;
}
