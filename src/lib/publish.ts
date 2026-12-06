/**
 * FE.publish.check + FE.publish.cutoff: Tier 0 rules for the /publish guide. No model, no network.
 * Every rule cites the arXiv help page it comes from (checked 2026-12-06):
 *   prep.html (metadata), availability.html (schedule), endorsement.html + blog 2026-01-21, blog 2026-10-01 (rate limits).
 */

export type Level = "error" | "warn" | "ok";
export interface Finding { field: "title" | "abstract" | "authors"; level: Level; msg: string }
export interface Metadata { title: string; abstract: string; authors: string }

export const ABSTRACT_MAX = 1920; // "abstracts longer than 1920 characters will not be accepted" (prep.html)
const NON_ASCII = /[^\x20-\x7e\n\r\t]/; // metadata fields are ASCII only; use TeX accents (\"o) instead
const AI_AUTHORS = /\b(chat\s*gpt|gpt-?\d|claude|gemini|copilot|llama|mistral|deepseek|large language model)\b/i;
const HONORIFIC = /(^|[\s,;])(dr|prof|professor|mr|mrs|ms|sir)\.?\s/i;

/** FE.publish.check: the arXiv metadata rules a paste box can test. Returns problems first, then the passes. */
export function checkMetadata(m: Metadata): Finding[] {
  const out: Finding[] = [];
  const title = m.title.trim();
  const abs = m.abstract.trim();
  const authors = m.authors.trim();

  if (!title) out.push({ field: "title", level: "warn", msg: "Add a title." });
  else {
    const letters = title.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 8 && letters === letters.toUpperCase()) out.push({ field: "title", level: "error", msg: "No all-caps titles. Use normal capitalisation." });
    if (NON_ASCII.test(title)) out.push({ field: "title", level: "error", msg: `Non-ASCII character "${title.match(NON_ASCII)![0]}". Metadata is ASCII only; write accents in TeX, e.g. \\"o.` });
  }

  if (!abs) out.push({ field: "abstract", level: "warn", msg: "Add an abstract." });
  else {
    if (abs.length > ABSTRACT_MAX) out.push({ field: "abstract", level: "error", msg: `${abs.length} characters; arXiv rejects abstracts over ${ABSTRACT_MAX}. Cut ${abs.length - ABSTRACT_MAX}.` });
    if (NON_ASCII.test(abs)) out.push({ field: "abstract", level: "error", msg: `Non-ASCII character "${abs.match(NON_ASCII)![0]}". Write it in TeX or plain ASCII.` });
  }

  if (!authors) out.push({ field: "authors", level: "warn", msg: "Add the authors, \"Firstname Lastname\", comma-separated." });
  else {
    if (/\bet\.?\s*al\b/i.test(authors)) out.push({ field: "authors", level: "error", msg: "List every author; \"et al.\" is not allowed." });
    if (AI_AUTHORS.test(authors)) out.push({ field: "authors", level: "error", msg: `"${authors.match(AI_AUTHORS)![0]}" can't be an author. Disclose AI tool use in the paper instead.` });
    if (HONORIFIC.test(` ${authors}`)) out.push({ field: "authors", level: "warn", msg: "Drop titles like Dr. or Prof." });
    if (NON_ASCII.test(authors)) out.push({ field: "authors", level: "error", msg: `Non-ASCII character "${authors.match(NON_ASCII)![0]}" in a name. Use TeX accents, e.g. Michal or Micha\\l.` });
  }

  const order: Record<Level, number> = { error: 0, warn: 1, ok: 2 };
  for (const f of ["title", "abstract", "authors"] as const) {
    if (!out.some((x) => x.field === f)) out.push({ field: f, level: "ok", msg: f === "abstract" ? `${abs.length} / ${ABSTRACT_MAX} characters.` : "Looks fine." });
  }
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

// ---------- FE.publish.cutoff: next arXiv deadline and announcement (US Eastern) ----------

const ET = "America/New_York";
const parts = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ET, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) };
};
/** The UTC instant of a wall-clock time in New York (handles DST). */
function etInstant(y: number, mo: number, d: number, h: number): Date {
  const guess = Date.UTC(y, mo - 1, d, h);
  const p = parts(new Date(guess));
  const offset = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - guess; // ET minus UTC, e.g. -5 h
  return new Date(guess - offset);
}

export interface Cutoff { cutoff: Date; announce: Date }

/**
 * Submissions received by 14:00 ET Mon–Fri are announced at 20:00 ET: Mon–Thu the same evening,
 * Friday's batch on Sunday. No announcements Friday or Saturday (availability.html). Holidays are not modelled.
 */
export function nextCutoff(now: Date): Cutoff {
  const p = parts(now);
  for (let add = 0; add < 8; add++) {
    const day = new Date(Date.UTC(p.y, p.mo - 1, p.d + add));
    const wd = day.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const cutoff = etInstant(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), 14);
    if (cutoff.getTime() <= now.getTime()) continue;
    const ann = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + (wd === 5 ? 2 : 0)));
    return { cutoff, announce: etInstant(ann.getUTCFullYear(), ann.getUTCMonth() + 1, ann.getUTCDate(), 20) };
  }
  throw new Error("unreachable: a weekday falls within 8 days");
}

export function fmtLeft(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  return d ? `${d}d ${h}h ${mi}m` : h ? `${h}h ${mi}m` : `${mi}m`;
}

// ---------- endorsement request ----------

export function endorsementEmail(v: { name: string; category: string; title: string }): string {
  const name = v.name.trim() || "[your name]";
  const cat = v.category.trim() || "[category, e.g. cs.LG]";
  const title = v.title.trim() || "[paper title]";
  return [
    `Subject: arXiv endorsement request for ${cat}`,
    "",
    "Dear Dr. [endorser's last name],",
    "",
    `I'm ${name}, and I'd like to post my first paper in ${cat} on arXiv: "${title}". arXiv asks new submitters for an endorsement from an established author in the field, and your work on [one specific paper of theirs you cite] is close to mine.`,
    "",
    "The draft is attached (or: [link]). Endorsing only confirms that this is a real research paper in the right category; arXiv says it is not peer review. If you're willing, arXiv's endorsement link and code are below.",
    "",
    "[paste the endorsement link and code from your arXiv email here]",
    "",
    "Thank you for considering it.",
    name,
  ].join("\n");
}
