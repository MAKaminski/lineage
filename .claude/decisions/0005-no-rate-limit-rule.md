# ADR 0005 — No WAF rate-limit rule (for now)

Date: 2026-12-03 · Status: accepted · Decided by Michael 2026-12-03, reversing the "30/min/IP (pending)" note in ARCHITECTURE.md.

## Context
The architecture graph carried a pending Vercel Firewall rate rule (30 requests/min per IP) to protect the Semantic Scholar key (1 request/s ≈ 1,800 new papers/hour) during a launch spike. Michael asked what it would cost before turning it on.

Vercel's WAF usage and pricing docs (last updated 2026-06-16) say:
- DDoS mitigation, IP blocking and custom deny/challenge rules are free on all plans. Blocked traffic incurs no CDN requests or data transfer.
- Rate limiting is metered on *allowed* requests: Hobby includes 1 rule and 1,000,000 allowed requests; Pro is usage-based at a regional rate.

## Decision
| # | Decision | Why |
|---|---|---|
| R1 | **Do not add a rate-limit rule.** Rely on Vercel's automatic DDoS mitigation | The failure it would prevent is already contained: stored papers (ADR 0002) and the 1-day CDN cache serve repeat views at no cost, and an S2 overload degrades to the existing 503 "busy, retrying" screen for *new* papers, not a bill |
| R2 | Watch instead: function logs carry `s2_error` per request; a run of refusals from one source gets a free IP-block or deny rule | Free, targeted, and only when evidence shows abuse |

## Revisit when
Logs show sustained S2 refusals from scripted traffic, or the project moves to Pro with real usage (then price the rule against the regional rate first).
