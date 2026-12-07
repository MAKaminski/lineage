# ADR 0012 — Versioned releases on GitHub (2026-12-07)

**Status:** accepted · Decided by Michael 2026-12-07.

## Context
Every merge to `main` deploys to production, so "what is live" was always clear but "what is stable" was not. Anyone deploying a fork, or rolling back, had no named version and no single place listing the env vars and limits that matter at deploy time.

## Decision
| # | Decision | Why |
|---|---|---|
| R1 | Semantic versions `vX.Y.Z`; `package.json` `version` matches the latest tag | One number in code, git and GitHub |
| R2 | `CHANGELOG.md` is the source of the notes; each section has **Deploy notes** (runtime, env vars, limits, smoke test, rollback). The GitHub release body is that section, copied | Notes are reviewed in the PR with the code, and a release never says something the repo does not |
| R3 | Tag the merge commit on `main`, after CI is green; mark it "latest" | The stable version is a commit that already passed CI and is deployed |
| R4 | Major = a public contract breaks (MCP tool names/inputs, `/api/*` JSON, URLs, a newly required env var) | Agents and forks depend on those |
| R5 | Non-app artifacts keep their own tag names (e.g. `intent-backfill-v1`) and are never marked latest | So "latest release" always means the app |

## Not done
- No release automation (release-please, a tag-triggered workflow). One release so far; revisit when releases are more than monthly.
