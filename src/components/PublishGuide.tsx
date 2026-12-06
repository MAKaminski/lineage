"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { track } from "@/lib/analytics";
import { parsePaper } from "@/lib/parse";
import { checkMetadata, endorsementEmail, fmtLeft, nextCutoff, type Finding } from "@/lib/publish";
import { Footer, Header } from "./Shell";

/** FE.publish.render: the /publish guide. All rules are Tier 0 (src/lib/publish.ts); progress lives in this browser only. */

const CHECKED = "2026-12-06";
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

const VENUES = [
  { id: "arxiv", name: "arXiv", fits: "physics, maths, CS, quantitative biology and finance, statistics, EESS, economics", note: "Free. Needs an endorsement for your first paper in a category. The checklist below walks through it.", href: "https://info.arxiv.org/help/submit/index.html" },
  { id: "medrxiv", name: "medRxiv", fits: "health and clinical research", note: "No charge to deposit. Upload one PDF (Word works too; convert LaTeX to PDF first). Screened for non-scientific or risky content, not peer reviewed.", href: "https://www.medrxiv.org/submit-a-manuscript" },
  { id: "biorxiv", name: "bioRxiv", fits: "biology", note: "medRxiv's sister server for the life sciences. Check its submission page for the current format rules.", href: "https://www.biorxiv.org/submit-a-manuscript" },
  { id: "zenodo", name: "Zenodo", fits: "any field, plus data and code", note: "Mints a DOI the moment you publish a record. Files are frozen after that; a new version gets its own DOI. If the paper already has a DOI, enter it so Zenodo doesn't mint a second one.", href: "https://help.zenodo.org/docs/deposit/about-records/" },
  { id: "ssrn", name: "SSRN", fits: "economics, law, finance and social sciences", note: "A common working-paper home in these fields. Check its author FAQ for current terms.", href: "https://www.ssrn.com/index.cfm/en/" },
] as const;

const STEPS = [
  "orcid", "endorse", "files", "metadata", "license", "ai", "timing", "limits", "refs", "after", "lineage",
] as const;
type Step = (typeof STEPS)[number];
const KEY = "lineage.publish.v1";

function Item({ id, n, title, done, onToggle, children }: { id: Step; n: number; title: string; done: boolean; onToggle: (s: Step) => void; children: React.ReactNode }) {
  return (
    <li style={{ listStyle: "none", border: "1px solid var(--line)", borderRadius: 10, padding: "14px 16px", marginBottom: 10, background: done ? "transparent" : "var(--panel)" }}>
      <label style={{ display: "flex", gap: 10, alignItems: "baseline", cursor: "pointer" }}>
        <input type="checkbox" checked={done} onChange={() => onToggle(id)} aria-label={`Mark step ${n} done`} />
        <span className="mono mu" style={{ fontSize: 12 }}>{String(n).padStart(2, "0")}</span>
        <b style={{ textDecoration: done ? "line-through" : "none", color: done ? "var(--mu)" : "var(--tx)" }}>{title}</b>
      </label>
      <div style={{ marginLeft: 46, marginTop: 6, fontSize: 14, lineHeight: 1.6 }}>{children}</div>
    </li>
  );
}

function Copy({ text, what, label = "Copy" }: { text: string; what: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="btn" onClick={() => { void navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); track("publish_copied", { what }); }}>
      {ok ? "Copied" : label}
    </button>
  );
}

const field = { width: "100%", boxSizing: "border-box" as const, background: "var(--bg)", color: "var(--tx)", border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px", font: "inherit", fontSize: 14 };
const color: Record<Finding["level"], string> = { error: "var(--warn-tx)", warn: "var(--mu)", ok: "var(--ac)" };
const mark: Record<Finding["level"], string> = { error: "✗", warn: "!", ok: "✓" };

function MetadataChecker() {
  const [m, setM] = useState({ title: "", abstract: "", authors: "" });
  const findings = useMemo(() => checkMetadata(m), [m]);
  const touched = m.title || m.abstract || m.authors;
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
      <input style={field} placeholder="Title" value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} aria-label="Title to check" />
      <input style={field} placeholder="Authors: Firstname Lastname, Firstname Lastname" value={m.authors} onChange={(e) => setM({ ...m, authors: e.target.value })} aria-label="Authors" />
      <textarea style={{ ...field, minHeight: 110, resize: "vertical" }} placeholder="Abstract" value={m.abstract} onChange={(e) => setM({ ...m, abstract: e.target.value })} aria-label="Abstract" />
      {touched ? (
        <ul style={{ margin: 0, paddingLeft: 0 }} aria-live="polite">
          {findings.map((f, i) => (
            <li key={i} style={{ listStyle: "none", fontSize: 13, color: color[f.level] }}>
              <span className="mono">{mark[f.level]} {f.field}</span> · {f.msg}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mu" style={{ fontSize: 13 }}>Paste your title, authors and abstract. Nothing leaves your browser.</div>
      )}
    </div>
  );
}

function Countdown() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setNow(new Date()));
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => { cancelAnimationFrame(raf); clearInterval(t); };
  }, []);
  if (!now) return <div className="mu" style={{ fontSize: 13 }}>Working out the next cutoff…</div>;
  const { cutoff, announce } = nextCutoff(now);
  const local = (d: Date) => d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div className="tile" style={{ display: "flex", gap: 24, flexWrap: "wrap", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 8, marginTop: 8 }}>
      <div><div className="cap">NEXT CUTOFF · 14:00 ET</div><b className="mono" style={{ fontSize: 18 }}>{fmtLeft(cutoff.getTime() - now.getTime())}</b><div className="mu" style={{ fontSize: 12 }}>{local(cutoff)} your time</div></div>
      <div><div className="cap">GOES LIVE · 20:00 ET</div><b className="mono" style={{ fontSize: 18 }}>{local(announce)}</b><div className="mu" style={{ fontSize: 12 }}>if it clears moderation</div></div>
    </div>
  );
}

function OpenLineage() {
  const router = useRouter();
  const [v, setV] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    const p = parsePaper(v);
    if (!p.ok) { setErr(p.error || "Paste an arXiv id or URL, or a DOI."); return; }
    track("publish_lineage_opened", { paper_key: p.key });
    router.push(p.path);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); go(); }} style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
      <input style={{ ...field, flex: 1, minWidth: 200 }} placeholder="Your arXiv id or URL, or a DOI" value={v} onChange={(e) => { setV(e.target.value); setErr(null); }} aria-label="Your paper" />
      <button className="btn btn-ac" type="submit">See its lineage</button>
      {err && <div style={{ width: "100%", fontSize: 13, color: "var(--warn-tx)" }}>{err}</div>}
    </form>
  );
}

function Endorse() {
  const [v, setV] = useState({ name: "", category: "", title: "" });
  const email = endorsementEmail(v);
  return (
    <details style={{ marginTop: 8 }}>
      <summary style={{ cursor: "pointer" }}>Write the endorsement request</summary>
      <div style={{ display: "grid", gap: 8, marginTop: 8, gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))" }}>
        <input style={field} placeholder="Your name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="Your name" />
        <input style={field} placeholder="Category, e.g. cs.LG" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} aria-label="Category" />
        <input style={field} placeholder="Paper title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} aria-label="Paper title" />
      </div>
      <pre className="mono" style={{ whiteSpace: "pre-wrap", fontSize: 12.5, background: "var(--bg)", border: "1px solid var(--line)", borderRadius: 8, padding: 12, marginTop: 8 }}>{email}</pre>
      <Copy text={email} what="endorsement_email" label="Copy email" />
    </details>
  );
}

export function PublishGuide() {
  const [done, setDone] = useState<Set<Step>>(new Set());
  const [venue, setVenue] = useState<string>("arxiv");
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      try { setDone(new Set(JSON.parse(localStorage.getItem(KEY) ?? "[]") as Step[])); } catch { /* private mode: start empty */ }
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  const toggle = (s: Step) => {
    const next = new Set(done);
    const on = !next.has(s);
    if (on) next.add(s); else next.delete(s);
    setDone(next);
    try { localStorage.setItem(KEY, JSON.stringify([...next])); } catch { /* not persisted */ }
    track("publish_step_toggled", { step: s, done: on, done_count: next.size, total: STEPS.length });
  };
  const v = VENUES.find((x) => x.id === venue)!;
  const step = (s: Step) => ({ id: s, n: STEPS.indexOf(s) + 1, done: done.has(s), onToggle: toggle });

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Header />
      <main style={{ flex: 1, maxWidth: 780, width: "100%", margin: "0 auto", padding: "28px 16px 48px", boxSizing: "border-box" }}>
        <div className="cap">GUIDE · FREE · NO ACCOUNT</div>
        <h1 style={{ fontSize: 30, letterSpacing: "-0.02em", margin: "6px 0 8px" }}>Post your paper</h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, marginTop: 0 }}>
          Everything between &quot;the PDF is done&quot; and &quot;people can read and cite it&quot;, on one page. Rules are checked against each server&apos;s own help pages ({CHECKED}) and linked, so you can confirm them before you rely on them.
        </p>

        <h2 style={{ fontSize: 18, marginTop: 28 }}>1 · Where should it go?</h2>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label="Venue">
          {VENUES.map((x) => (
            <button key={x.id} className="chipbtn" aria-pressed={venue === x.id} onClick={() => { setVenue(x.id); track("publish_venue_selected", { venue: x.id }); }}>{x.name}</button>
          ))}
        </div>
        <div style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "12px 16px", marginTop: 10, fontSize: 14, lineHeight: 1.6 }}>
          <b>{v.name}</b> <span className="mu">· {v.fits}</span>
          <div>{v.note} <A href={v.href}>Their page →</A></div>
          {v.id !== "arxiv" && <div className="mu" style={{ marginTop: 4 }}>Steps 1, 4, 6, 9, 10 and 11 below apply wherever you post.</div>}
        </div>

        <h2 style={{ fontSize: 18, marginTop: 28 }}>2 · The arXiv checklist <span className="mu mono" style={{ fontSize: 13, fontWeight: 400 }}>{done.size}/{STEPS.length}</span></h2>
        <div style={{ height: 4, background: "var(--line)", borderRadius: 2, margin: "0 0 14px" }}><div style={{ height: 4, width: `${(done.size / STEPS.length) * 100}%`, background: "var(--ac)", borderRadius: 2, transition: "width .2s" }} /></div>
        <ol style={{ padding: 0, margin: 0 }}>
          <Item {...step("orcid")} title="Get an ORCID iD">
            Free, and it stays yours for your whole career, even if your name or employer changes. arXiv, journals and Semantic Scholar can all link to it. <A href="https://info.orcid.org/researcher-faq/">ORCID FAQ</A>
          </Item>
          <Item {...step("endorse")} title="Create an arXiv account and get endorsed">
            Your first paper in a category needs an endorsement. <b>Since 2026-01-21 an institutional email alone no longer qualifies.</b> New authors need either (a) an institutional email <i>and</i> earlier authorship on an accepted arXiv paper in that field, or (b) a personal endorsement from an established author in the field. Endorsers need papers in that field submitted 3 months to 5 years ago. arXiv staff can&apos;t endorse you or waive it. Endorsement is not peer review. <A href="https://info.arxiv.org/help/endorsement.html">Endorsement</A> · <A href="https://blog.arxiv.org/2026/01/21/attention-authors-updated-endorsement-policy">2026 change</A>
            <Endorse />
          </Item>
          <Item {...step("files")} title="Prepare the files">
            arXiv prefers (La)TeX source, then PDF, then HTML. <b>Word isn&apos;t accepted</b>; nor is a PDF made from TeX (send the source). Put multiple files in a .zip or .tar.gz. File names may only use <code>a–z A–Z 0–9 _ + - . , =</code> and are case-sensitive. Since 2026-02 arXiv warns on images over 34 megapixels. <A href="https://info.arxiv.org/help/submit/index.html">Submit help</A>
          </Item>
          <Item {...step("metadata")} title="Check your title, authors and abstract">
            Metadata is ASCII only (write accents in TeX), no all-caps titles, every author listed as &quot;Firstname Lastname&quot; (no &quot;et al.&quot;, no AI tools), abstract ≤ 1,920 characters. <A href="https://info.arxiv.org/help/prep.html">Metadata rules</A>
            <MetadataChecker />
          </Item>
          <Item {...step("license")} title="Pick a category and a license">
            The license can&apos;t be changed later. Options: CC BY, CC BY-SA, CC BY-NC-SA, CC BY-NC-ND (all 4.0), arXiv&apos;s non-exclusive license, or CC0. arXiv encourages a liberal license; <b>CC BY 4.0</b> is the most permissive that still requires credit. <A href="https://info.arxiv.org/help/license/index.html">Licenses</A>
          </Item>
          <Item {...step("ai")} title="Disclose AI tool use">
            arXiv asks you to report significant use of sophisticated tools, which now explicitly includes text-to-text generative AI. You are responsible for all of the content. <A href="https://info.arxiv.org/help/moderation/index.html">Moderation</A>
          </Item>
          <Item {...step("timing")} title="Submit before the cutoff">
            Submissions received by 14:00 ET Monday–Friday are announced at 20:00 ET. Friday&apos;s batch goes out on Sunday, and there are no announcements on Friday or Saturday. Holidays shift this; 2026-12-25 is one. Quality checks can take one to four days. <A href="https://info.arxiv.org/help/availability.html">Schedule</A>
            <Countdown />
          </Item>
          <Item {...step("limits")} title="Know the submission limits">
            <b>Since 2026-10-01:</b> up to two new submissions per calendar month, and at most three active at once. Rejections count toward the month; deleting a paper before it&apos;s announced doesn&apos;t. Co-authors&apos; counts aren&apos;t affected. <A href="https://blog.arxiv.org/2026/10/01/updated-rate-limit-policy/">Rate limits</A>
          </Item>
          <Item {...step("refs")} title="Make your references traceable">
            Put an arXiv id or a DOI on every reference that has one. That is how Semantic Scholar links your paper to the work it builds on. References it can&apos;t resolve show up as <i>detached</i> in a lineage graph, and nobody can click through them. Use full titles; truncated or garbled ones are the most common reason a reference fails to resolve.
          </Item>
          <Item {...step("after")} title="After it's announced">
            <b>Claim your Semantic Scholar author page</b> (Claim Author Page; use an email that appears on your papers) so new papers attach to it automatically. To fix a mistake, submit a <b>replacement</b>: every change makes a new version, earlier versions stay public, and the Comments field says what changed. <b>Withdrawing</b> also creates a new version with a public reason; it isn&apos;t for journal publication (add the journal reference instead). <A href="https://www.semanticscholar.org/faq">Semantic Scholar FAQ</A> · <A href="https://info.arxiv.org/help/replace.html">Replace</A> · <A href="https://info.arxiv.org/help/withdraw.html">Withdraw</A>
          </Item>
          <Item {...step("lineage")} title="See where your ideas come from">
            Once Semantic Scholar has indexed it (new papers can take a few days), Lineage maps your references as idea branches. You&apos;ll see who they trace back to and how much each branch counts, and you get a share card for announcing the paper.
            <OpenLineage />
          </Item>
        </ol>
        <p className="mu" style={{ fontSize: 13, marginTop: 20 }}>Not affiliated with arXiv, medRxiv, bioRxiv, Zenodo, SSRN, ORCID or Semantic Scholar. Your ticks are saved only in this browser. Spot something out of date? <a href="https://github.com/MAKaminski/lineage/issues" target="_blank" rel="noreferrer" onClick={() => track("github_clicked", { from: "publish_issues", path: "/publish" })}>Open an issue</a>.</p>
      </main>
      <Footer />
    </div>
  );
}
