/**
 * Regenerates the generated blocks in ARCHITECTURE.md from src/commands.ts and processes.yaml.
 *   pnpm arch          # rewrite blocks
 *   pnpm arch --check  # exit 1 if ARCHITECTURE.md is stale or the registry breaks a rule
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { commands } from "../src/commands";

const procs = (parse(readFileSync("processes.yaml", "utf8")) as { processes: { id: string; layer: string; status: string; trigger: string; output: string; budget: string; code: string | null }[] }).processes;
const problems: string[] = [];
const ids = new Set(procs.map((p) => p.id));
if (ids.size !== procs.length) problems.push("duplicate process id in processes.yaml");
for (const c of commands) {
  if (!c.endpoint) problems.push(`${c.id}: no endpoint`);
  if (!/^[a-z]+$/.test(c.noun) || !/^[a-z]+$/.test(c.verb)) problems.push(`${c.id}: off-grammar`);
  for (const p of c.processes) if (!ids.has(p)) problems.push(`${c.id}: unknown process ${p}`);
}
const esc = (s: string) => s.replace(/\|/g, "\\|");
const cli = ["| Command | Args / flags | Does | Returns (`--json`) | Exit codes | Calls |", "|---|---|---|---|---|---|",
  ...commands.filter((c) => c.surfaces.includes("cli")).map((c) => `| \`lineage ${c.noun} ${c.verb}\` | ${c.arg ? `\`<${c.arg.name}>\` ` : ""}${(c.flags ?? []).map((f) => `\`--${f.name}\``).join(" ")} | ${esc(c.help)} | ${esc(c.returns ?? "—")} | 0 ok · 1 bad input · 2 upstream | \`${esc(c.endpoint)}\` |`)].join("\n");
const actions = ["| Action | Where | Shortcut | Calls | Feedback (≤ 100 ms) | Process |", "|---|---|---|---|---|---|",
  ...commands.filter((c) => c.surfaces.some((s) => s !== "cli")).map((c) => `| ${esc(c.title)} | ${esc(c.route ?? "any")} | ${c.shortcut ? `\`${c.shortcut}\`` : "⌘K"} | \`${esc(c.endpoint)}\` | ${c.endpoint === "none" ? "instant (in payload)" : c.endpoint.startsWith("GET /api/graph") ? "clone-log skeleton" : "new tab / toast"} | ${c.processes.join(", ") || "—"} |`)].join("\n");
const proc = ["| Process | Layer | Status | Trigger | Output | Budget | Code |", "|---|---|---|---|---|---|---|",
  ...procs.map((p) => `| ${p.id} | ${p.layer} | ${p.status} | ${esc(p.trigger)} | ${esc(p.output)} | ${esc(p.budget)} | ${p.code ? `\`${p.code}\`` : "—"} |`)].join("\n");

const blocks: Record<string, string> = { cli, actions, processes: proc };
const path = "ARCHITECTURE.md";
const before = readFileSync(path, "utf8");
let after = before;
for (const [k, v] of Object.entries(blocks)) {
  const re = new RegExp(`(<!-- gen:${k} -->)[\\s\\S]*?(<!-- /gen:${k} -->)`);
  if (!re.test(after)) problems.push(`ARCHITECTURE.md missing gen:${k} block`);
  after = after.replace(re, (_m, open: string, close: string) => `${open}\n${v}\n${close}`); // function form: "$1"/"$2" in budgets ("$2/M") are text, not capture groups
}
if (process.argv.includes("--check")) {
  if (after !== before) problems.push("ARCHITECTURE.md generated blocks are stale (run pnpm arch)");
  if (problems.length) { console.error(problems.map((p) => `✗ ${p}`).join("\n")); process.exit(1); }
  console.log("✓ ARCHITECTURE.md in sync with registry");
} else {
  writeFileSync(path, after);
  if (problems.length) { console.error(problems.map((p) => `✗ ${p}`).join("\n")); process.exit(1); }
  console.log("ARCHITECTURE.md generated blocks written");
}
