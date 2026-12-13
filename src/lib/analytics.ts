import posthog from "posthog-js";

/**
 * MW.analytics.track (client): the one list of product events. Names are object_verb, snake_case.
 * A typed map so a call site cannot invent an event or drop a property. No-op without a token.
 */
export interface Events {
  /** A lineage graph rendered (seed, stored or live): the top of every funnel. */
  paper_viewed: { paper_key: string; title: string; source: string; refs: number; branches: number; people: number };
  /** The graph could not be shown. */
  paper_load_failed: { paper_key: string; state: "empty" | "busy" | "error"; message?: string };
  /** Any registry command run from a button, the ⌘K palette or a shortcut. */
  command_run: { command_id: string; noun: string; verb: string };
  /** author_name = the OpenAlex display name of the resolved record (never typed text): ranked by MW.highlights.rank. */
  author_timeline_viewed: { author_id: string; author_name: string; works: number };
  repo_mapped: { repo: string; papers: number };
  /** /publish: a guide step ticked or unticked. */
  publish_step_toggled: { step: string; done: boolean; done_count: number; total: number };
  /** /publish: the reader chose where they are posting. */
  publish_venue_selected: { venue: string };
  /** /publish: a template or link copied. */
  publish_copied: { what: string };
  /** /publish: the reader opened their own posted paper in Lineage. */
  publish_lineage_opened: { paper_key: string };
}

export const analyticsOn = () => !!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

export function track<E extends keyof Events>(event: E, props: Events[E]): void {
  if (!analyticsOn()) return;
  posthog.capture(event, props);
}
