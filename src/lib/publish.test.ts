import { describe, expect, it } from "vitest";
import { ABSTRACT_MAX, checkMetadata, endorsementEmail, fmtLeft, nextCutoff } from "./publish";

const errs = (m: Parameters<typeof checkMetadata>[0]) => checkMetadata(m).filter((f) => f.level === "error").map((f) => f.field);

describe("FE.publish.check (arXiv prep.html rules)", () => {
  const ok = { title: "Attention Is All You Need", abstract: "We propose a new architecture.", authors: "Ashish Vaswani, Noam Shazeer" };
  it("golden: a clean record has no errors and reports the character count", () => {
    expect(errs(ok)).toEqual([]);
    expect(checkMetadata(ok).find((f) => f.field === "abstract")!.msg).toBe(`30 / ${ABSTRACT_MAX} characters.`);
  });
  it("edge: exactly 1920 characters passes, 1921 fails", () => {
    expect(errs({ ...ok, abstract: "a".repeat(1920) })).toEqual([]);
    expect(errs({ ...ok, abstract: "a".repeat(1921) })).toEqual(["abstract"]);
  });
  it("must-refuse: all-caps title, non-ASCII, et al., an AI author", () => {
    expect(errs({ ...ok, title: "ATTENTION IS ALL YOU NEED" })).toEqual(["title"]);
    expect(errs({ ...ok, authors: "Michał Kaminski" })).toEqual(["authors"]);
    expect(errs({ ...ok, abstract: "We use “smart quotes”." })).toEqual(["abstract"]);
    expect(errs({ ...ok, authors: "A. Vaswani et al." })).toEqual(["authors"]);
    expect(errs({ ...ok, authors: "Jane Doe, ChatGPT" })).toEqual(["authors"]);
  });
  it("short acronyms in a title are not all-caps; honorifics only warn", () => {
    expect(errs({ ...ok, title: "BERT" })).toEqual([]);
    expect(checkMetadata({ ...ok, authors: "Dr. Jane Doe" }).find((f) => f.field === "authors")!.level).toBe("warn");
  });
});

describe("FE.publish.cutoff (availability.html schedule, US Eastern)", () => {
  const at = (iso: string) => nextCutoff(new Date(iso));
  it("Tuesday before 14:00 ET → today's cutoff, announced 20:00 ET (EST, UTC-5)", () => {
    const c = at("2026-12-08T17:00:00Z"); // Tue 12:00 ET
    expect(c.cutoff.toISOString()).toBe("2026-12-08T19:00:00.000Z");
    expect(c.announce.toISOString()).toBe("2026-12-09T01:00:00.000Z");
  });
  it("Thursday after 14:00 ET → Friday's cutoff, announced Sunday 20:00", () => {
    const c = at("2026-12-10T20:30:00Z"); // Thu 15:30 ET
    expect(c.cutoff.toISOString()).toBe("2026-12-11T19:00:00.000Z");
    expect(c.announce.toISOString()).toBe("2026-12-14T01:00:00.000Z"); // Sun 13 Dec 20:00 ET
  });
  it("Saturday → Monday's cutoff, announced Monday 20:00", () => {
    const c = at("2026-12-12T15:00:00Z");
    expect(c.cutoff.toISOString()).toBe("2026-12-14T19:00:00.000Z");
    expect(c.announce.toISOString()).toBe("2026-12-15T01:00:00.000Z");
  });
  it("daylight time: a July Wednesday cutoff is 18:00 UTC (EDT, UTC-4)", () => {
    expect(at("2026-07-15T12:00:00Z").cutoff.toISOString()).toBe("2026-07-15T18:00:00.000Z");
  });
  it("fmtLeft", () => {
    expect(fmtLeft(((26 * 60) + 5) * 60000)).toBe("1d 2h 5m");
    expect(fmtLeft(59 * 60000)).toBe("59m");
  });
});

describe("endorsement email", () => {
  it("fills what it has and leaves visible placeholders for the rest", () => {
    const e = endorsementEmail({ name: "Jane Doe", category: "cs.LG", title: "" });
    expect(e).toContain("Subject: arXiv endorsement request for cs.LG");
    expect(e).toContain("[paper title]");
    expect(e).toContain("not peer review");
  });
});
