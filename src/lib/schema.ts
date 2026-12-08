import { z } from "zod";

/** Primary citation type. "untyped" = Semantic Scholar gave no label (FINDINGS §2). */
export const Primary = z.enum(["methodology", "result", "background", "untyped"]);
export type Primary = z.infer<typeof Primary>;

export const Author = z.object({ authorId: z.string().nullable(), name: z.string() });
export type Author = z.infer<typeof Author>;

export const Head = z.object({
  s2PaperId: z.string(),
  /** Route + store key (OPP-2.1): the arXiv id, or "s2:<40-hex>" for papers not on arXiv */
  key: z.string(),
  arxivId: z.string().nullable(),
  title: z.string(),
  year: z.number().int().nullable(),
  publicationDate: z.string().nullable(),
  authors: z.array(Author),
  referenceCount: z.number().int().nullable(),
});
export type Head = z.infer<typeof Head>;

/** One reference of HEAD = one commit. */
export const Node = z.object({
  id: z.string(), // s2PaperId, or "unresolved:<n>"
  resolved: z.boolean(),
  arxivId: z.string().nullable(),
  title: z.string(),
  short: z.string(),
  year: z.number().int().nullable(),
  authors: z.array(Author), // capped at 10 (D7)
  authorCount: z.number().int(),
  intents: z.array(z.string()),
  primary: Primary,
  influential: z.boolean(),
  contexts: z.array(z.string()), // citing sentences in HEAD, capped
  citationCount: z.number().int().nullable(),
  points: z.number().int(), // 1 + 2·influential + 1·methodology
  branch: z.string(), // branch id, "misc" for unnamed
  parent: z.string().nullable(), // node id of the earlier ref it builds on
  lane: z.number().int(),
  plotted: z.boolean(), // drawn on the graph (resolved + has year)
  /** Folded in the UI, points 0. MW.ref.classify: "notCitation" = parse junk (checklist line, figure text); MW.ref.recover: "duplicate" = repeats a resolved reference */
  kind: z.enum(["notCitation", "duplicate"]).optional(),
  /** MW.ref.recover: resolved by an exact OpenAlex title match, not by Semantic Scholar */
  resolution: z.literal("title-match").optional(),
});
export type Node = z.infer<typeof Node>;

export const Branch = z.object({
  id: z.string(),
  name: z.string(), // "retrieval/"
  lane: z.number().int(),
  color: z.number().int(), // palette index; -1 = misc grey
  points: z.number().int(),
  stake: z.number(), // points / total
  nodes: z.array(z.string()),
  forkFrom: z.string().nullable(), // node id on another branch where this branch starts
  firstYear: z.number().int().nullable(),
  lastYear: z.number().int().nullable(),
  /** chain = linked by citations (default); topic = sparse paper, grouped by a shared title word ("~word/") */
  kind: z.enum(["chain", "topic"]).optional(),
});
export type Branch = z.infer<typeof Branch>;

export const Person = z.object({
  authorId: z.string().nullable(),
  name: z.string(),
  score: z.number().int(),
  papers: z.number().int(),
  paperShorts: z.array(z.string()),
  branch: z.string(),
  stake: z.number(),
  math: z.string(),
  /** Every branch this person scores on, most points first (issue #9) */
  branches: z.array(z.string()).optional(),
  /** Merge-base node id of the person's top two named branches; null = independent at depth 1 */
  mergeBase: z.string().nullable().optional(),
});
export type Person = z.infer<typeof Person>;

export const TimelineBucket = z.object({
  year: z.number().int(),
  count: z.number().int(),
  byPrimary: z.record(Primary, z.number().int()),
});
export type TimelineBucket = z.infer<typeof TimelineBucket>;

export const SankeyEdge = z.object({ from: z.string(), to: z.string(), value: z.number().int() });
export type SankeyEdge = z.infer<typeof SankeyEdge>;

export const Stats = z.object({
  refs: z.number().int(),
  resolved: z.number().int(),
  influential: z.number().int(),
  branches: z.number().int(),
  oldest: z.number().int().nullable(),
  span: z.number().int().nullable(),
  medianAge: z.number().nullable(),
  top2Share: z.number(),
  hhi: z.number(),
  totalPoints: z.number().int(),
  crossCitations: z.number().int(),
});
export type Stats = z.infer<typeof Stats>;

/** Reference list provider: Semantic Scholar, or OpenAlex when S2 has none (ADR 0003, E3). */
export const RefSource = z.enum(["s2", "openalex"]);
export type RefSource = z.infer<typeof RefSource>;

export const Meta = z.object({
  schemaVersion: z.literal(1),
  depth: z.literal(1),
  source: z.enum(["fixture", "live", "seed", "stored"]),
  branchMode: z.enum(["branches", "lanes"]),
  s2Calls: z.number().int(),
  referenceCountGap: z.number().int().nullable(),
  warnings: z.array(z.string()),
  refSource: RefSource.optional(),
  /** Rows dropped by MW.ref.classify; pointsRemoved = the points they would have scored */
  skipped: z.object({ notCitation: z.number().int(), duplicate: z.number().int().optional(), pointsRemoved: z.number().int() }).optional(),
  /** MW.ref.recover: detached rows resolved by exact OpenAlex title match */
  recovered: z.number().int().optional(),
});
export type Meta = z.infer<typeof Meta>;

/** MW.merge.assign: an in-set citation that is not the parent link (target not newer than source) */
export const Merge = z.object({ source: z.string(), target: z.string(), crossBranch: z.boolean() });
export type Merge = z.infer<typeof Merge>;
/** MW.merge.base: per named-branch pair, the most recent node both reach; null = independent at depth 1 */
export const Convergence = z.object({ a: z.string(), b: z.string(), mergeBase: z.string().nullable(), shared: z.number().int() });
export type Convergence = z.infer<typeof Convergence>;

export const Graph = z.object({
  head: Head,
  nodes: z.array(Node),
  edges: z.array(z.object({ source: z.string(), target: z.string() })), // parent links
  merges: z.array(Merge).default([]),
  convergence: z.array(Convergence).default([]),
  branches: z.array(Branch),
  people: z.array(Person),
  headAuthors: z.array(Author),
  timeline: z.array(TimelineBucket),
  sankey: z.array(SankeyEdge),
  stats: Stats,
  meta: Meta,
});
export type Graph = z.infer<typeof Graph>;

export const Seed = z.object({ arxivId: z.string(), title: z.string(), year: z.number().int().nullable(), refs: z.number().int(), branches: z.array(z.string()) });
export type Seed = z.infer<typeof Seed>;

export const ApiError = z.object({ error: z.enum(["bad_id", "not_found", "upstream_busy", "upstream_error", "timeout"]), message: z.string(), retryAfter: z.number().optional() });
export type ApiError = z.infer<typeof ApiError>;

/* ---------- Raw Semantic Scholar bundle (fixtures and live share this shape) ---------- */

const RawAuthor = z.object({ authorId: z.string().nullable().optional(), name: z.string().nullable().optional() });
const RawPaper = z.object({
  paperId: z.string().nullable().optional(),
  externalIds: z.record(z.string(), z.unknown()).nullable().optional(),
  title: z.string().nullable().optional(),
  year: z.number().nullable().optional(),
  citationCount: z.number().nullable().optional(),
  authors: z.array(RawAuthor).nullable().optional(),
  authorCount: z.number().optional(), // only in trimmed fixtures
});
export const RawReference = z.object({
  isInfluential: z.boolean().nullable().optional(),
  intents: z.array(z.string()).nullable().optional(),
  contexts: z.array(z.string()).nullable().optional(),
  citedPaper: RawPaper.nullable(),
  /** MW.ref.recover (OPP-2.3.E1): "title-match" = resolved via an exact OpenAlex title match; "duplicate" = repeats duplicateOf */
  resolution: z.enum(["title-match", "duplicate"]).optional(),
  duplicateOf: z.string().optional(),
});
export type RawReference = z.infer<typeof RawReference>;

export const RawBundle = z.object({
  paper: z.object({
    paperId: z.string(),
    externalIds: z.record(z.string(), z.unknown()).nullable().optional(),
    title: z.string(),
    year: z.number().nullable().optional(),
    referenceCount: z.number().nullable().optional(),
    publicationDate: z.string().nullable().optional(),
    authors: z.array(RawAuthor).nullable().optional(),
  }),
  references: z.array(RawReference),
  /** ref → refs it cites (s2 paperIds). null = batch call failed → lanes mode. */
  refEdges: z.array(z.object({ id: z.string(), refs: z.array(z.string()) })).nullable(),
  /** Where the references came from. Absent = Semantic Scholar (all bundles before ADR 0003). */
  refSource: RefSource.optional(),
});
export type RawBundle = z.infer<typeof RawBundle>;

/* ---------- Author timeline (ADR 0004): one person's works, from OpenAlex ---------- */

export const WorkType = z.enum(["article", "preprint", "conference", "thesis", "book", "other"]);
export type WorkType = z.infer<typeof WorkType>;

/** One candidate for a typed name. Names are ambiguous, so search returns a short list. */
export const AuthorCandidate = z.object({
  id: z.string(), // OpenAlex author id, "A123…"
  name: z.string(),
  works: z.number().int(),
  citedBy: z.number().int(),
  orcid: z.string().nullable(),
  institution: z.string().nullable(),
});
export type AuthorCandidate = z.infer<typeof AuthorCandidate>;

export const AuthorWork = z.object({
  id: z.string(), // OpenAlex work id, "W123…"
  title: z.string(),
  year: z.number().int().nullable(),
  date: z.string().nullable(),
  type: WorkType,
  venue: z.string().nullable(),
  arxivId: z.string().nullable(), // links to /abs/[id] (the lineage graph)
  doi: z.string().nullable(),
  url: z.string().nullable(), // best landing page when there is no arXiv id
  citedBy: z.number().int(),
  authorCount: z.number().int(),
  position: z.number().int().nullable(), // 1-based author position of this person, null if not listed
  coauthors: z.array(z.string()), // up to 3, this person excluded
});
export type AuthorWork = z.infer<typeof AuthorWork>;

export const AuthorTimeline = z.object({
  author: AuthorCandidate,
  works: z.array(AuthorWork), // newest first
  years: z.array(z.object({ year: z.number().int(), count: z.number().int(), byType: z.record(WorkType, z.number().int()) })),
  stats: z.object({ works: z.number().int(), onArxiv: z.number().int(), citedBy: z.number().int(), firstYear: z.number().int().nullable(), lastYear: z.number().int().nullable(), coauthors: z.number().int() }),
  meta: z.object({ schemaVersion: z.literal(1), source: z.literal("openalex"), truncated: z.boolean(), calls: z.number().int() }),
});
export type AuthorTimeline = z.infer<typeof AuthorTimeline>;

/* ---------- Repo lineage (ADR 0007): the papers behind a GitHub repository ---------- */

export const RepoPaper = z.object({
  arxivId: z.string(),
  foundIn: z.string(), // repo file path where the id was first seen
  status: z.enum(["ok", "error", "skipped"]), // skipped = over the per-request time budget; open it to build
  message: z.string().nullable(),
  title: z.string().nullable(),
  year: z.number().int().nullable(),
  refs: z.number().int().nullable(),
  branches: z.array(z.object({ name: z.string(), stake: z.number(), color: z.number().int() })), // top 4, misc excluded
  svg: z.string().nullable(), // FE.paper.svg thumbnail
});
export type RepoPaper = z.infer<typeof RepoPaper>;

export const RepoPapers = z.object({
  repo: z.object({ fullName: z.string(), url: z.string(), description: z.string().nullable(), stars: z.number().int().nullable() }),
  papers: z.array(RepoPaper), // README first, then CITATION.cff, then docs; capped at MAX_PAPERS
  arxivIdsFound: z.number().int(), // before the cap
  dois: z.array(z.string()), // not on arXiv: listed, not mapped
  filesRead: z.number().int(),
  warnings: z.array(z.string()),
  meta: z.object({ schemaVersion: z.literal(1), ms: z.number().int() }),
});
export type RepoPapers = z.infer<typeof RepoPapers>;

// ---- Trending highlights (ADR 0013) ----
export const HighlightKind = z.enum(["paper", "author", "repo"]);
export type HighlightKind = z.infer<typeof HighlightKind>;

/** One ranked lookup. score = people + max(0, people − prevPeople) (H3). */
export const HighlightItem = z.object({
  kind: HighlightKind,
  /** paper key (arXiv id / s2:… / doi:…), OpenAlex author id, or owner/name */
  key: z.string(),
  label: z.string(),
  /** Lineage path, e.g. /abs/1706.03762 */
  href: z.string(),
  people: z.number().int().nonnegative(),
  prevPeople: z.number().int().nonnegative(),
  views: z.number().int().nonnegative(),
  score: z.number().int().nonnegative(),
  isNew: z.boolean(),
});
export type HighlightItem = z.infer<typeof HighlightItem>;

/** One search-engine query that brought people to Lineage (ADR 0014). score = clicks + max(0, clicks − prevClicks) (S6). */
export const SearchItem = z.object({
  /** normalised: lowercase, single spaces, ≤ 80 chars, passed the S5 character rules */
  query: z.string().max(80),
  clicks: z.number().int().nonnegative(),
  prevClicks: z.number().int().nonnegative(),
  impressions: z.number().int().nonnegative(),
  /** average Google result position this week (1 = top) */
  position: z.number().nonnegative(),
  score: z.number().int().nonnegative(),
  isNew: z.boolean(),
});
export type SearchItem = z.infer<typeof SearchItem>;
export const SearchesStatus = z.enum(["ok", "empty", "off", "unavailable"]);
export type SearchesStatus = z.infer<typeof SearchesStatus>;

export const Highlights = z.object({
  version: z.literal(1),
  /** ok = at least one list has items · empty = data source works but nothing passed the floor · off = no source configured · unavailable = source failed */
  status: z.enum(["ok", "empty", "off", "unavailable"]),
  source: z.enum(["blob", "fixture", "none"]),
  generatedAt: z.string().nullable(),
  windowDays: z.literal(7),
  papers: z.array(HighlightItem),
  authors: z.array(HighlightItem),
  repos: z.array(HighlightItem),
  /** Search Console queries (ADR 0014). Defaults keep payloads stored before 0014 valid (S8). */
  searches: z.array(SearchItem).default([]),
  /** Search Console's own status, independent of PostHog's (S7) */
  searchesStatus: SearchesStatus.default("off"),
  /** Ready-to-paste text for posts on other platforms */
  post: z.string(),
  /** ≤ 280 chars */
  postShort: z.string().max(280),
  note: z.string(),
});
export type Highlights = z.infer<typeof Highlights>;
export type HighlightsInput = z.input<typeof Highlights>;
