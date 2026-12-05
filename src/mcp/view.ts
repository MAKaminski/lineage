/**
 * FE.paper.view: the MCP App view (MCP Apps, ui:// resource) that Claude renders inline in chat for the paper_* tools.
 * One self-contained HTML page. The App bridge (@modelcontextprotocol/ext-apps, app-with-deps build) is served from
 * our own origin at /mcp/app-with-deps.js (copied at build by scripts/mcp-assets.mjs) and allowed by the resource CSP.
 * Data arrives as the tool result's structuredContent (PaperViewModel); clicking a node calls paper_map again in place.
 */
export const VIEW_URI = "ui://lineage/paper.html";

export function viewHtml(origin: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lineage</title>
<style>
:root{color-scheme:dark;--bg:#0b0d10;--panel:#111418;--line:#1e232b;--tx:#e6e9ee;--tx2:#a9b1bc;--mu:#8a93a0;--ac:#3ddc97;--on-ac:#06110c;--grid:#151920;
--b0:#5b9dff;--b1:#3ddc97;--b2:#b18cff;--b3:#ffa657;--b4:#ff7b9c;--b5:#56d4dd;--bm:#7d8794}
:root[data-theme=light]{color-scheme:light;--bg:#f6f7f9;--panel:#fff;--line:#e2e5ea;--tx:#12151a;--tx2:#3b434e;--mu:#5a6370;--ac:#0e8f5b;--on-ac:#fff;--grid:#eef0f3;
--b0:#1f5fd6;--b1:#0e8f5b;--b2:#7a45d6;--b3:#b85c00;--b4:#c2185b;--b5:#00838f;--bm:#5a6370}
*{box-sizing:border-box}
html,body{margin:0;background:transparent}
body{color:var(--tx);font:14px/1.45 var(--font-sans,system-ui,-apple-system,sans-serif)}
.mono{font-family:var(--font-mono,ui-monospace,SFMono-Regular,Menlo,monospace)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.top{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:flex-start;justify-content:space-between;padding:14px 16px 10px}
.kick{font-size:11px;color:var(--mu)}.kick b{color:var(--ac);font-weight:600}
h1{font-size:18px;line-height:1.25;margin:3px 0 2px;font-weight:650}
.au{color:var(--mu);font-size:12.5px}
.tabs{display:flex;gap:3px;background:var(--bg);border:1px solid var(--line);border-radius:9px;padding:3px}
.tab{border:0;border-radius:6px;padding:6px 11px;font:12.5px var(--font-mono,ui-monospace,monospace);background:transparent;color:var(--mu);cursor:pointer}
.tab[aria-selected=true]{background:var(--ac);color:var(--on-ac);font-weight:600}
.stats{display:flex;flex-wrap:wrap;gap:1px;background:var(--line);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.st{flex:1 1 90px;background:var(--panel);padding:7px 12px}.st .k{font-size:10px;letter-spacing:.08em;color:var(--mu)}.st .v{font-size:16px;font-weight:650}
.pane{padding:6px 10px 10px}
svg{display:block;width:100%;height:auto}
.node{cursor:default}.node[data-arxiv]{cursor:pointer}.node[data-arxiv]:hover circle,.node[data-arxiv]:focus circle{stroke-width:4;fill:var(--grid)}
.flow{stroke-dasharray:6 10;animation:fl 1.6s linear infinite}@keyframes fl{to{stroke-dashoffset:-32}}
@media (prefers-reduced-motion:reduce){.flow{animation:none}}
.row{display:grid;grid-template-columns:22px minmax(110px,1.3fr) 2fr 58px;gap:10px;align-items:center;padding:7px 4px;border-top:1px solid var(--line);font-size:12.5px}
.row:first-child{border-top:0}.bar{height:8px;border-radius:4px;background:var(--grid);overflow:hidden}.bar i{display:block;height:100%}
.r{text-align:right}.mu{color:var(--mu)}
.cap{display:flex;height:22px;border-radius:6px;overflow:hidden;margin:8px 0 10px}.cap i{display:block;height:100%}
.foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:9px 16px;border-top:1px solid var(--line);font-size:12px;color:var(--mu)}
.btn{border:1px solid var(--line);background:transparent;color:var(--tx);border-radius:8px;padding:6px 10px;font:12px var(--font-mono,ui-monospace,monospace);cursor:pointer}
.btn:hover{border-color:var(--ac)}.btn.ac{background:var(--ac);color:var(--on-ac);border:0;font-weight:600}
.msg{padding:28px 16px;text-align:center;color:var(--mu)}
.spin{display:inline-block;width:14px;height:14px;border:2px solid var(--line);border-top-color:var(--ac);border-radius:50%;animation:sp .8s linear infinite;vertical-align:-2px;margin-right:8px}@keyframes sp{to{transform:rotate(360deg)}}
</style>
</head>
<body>
<div id="root" class="card"><div class="msg"><span class="spin"></span>Building the lineage…</div></div>
<script type="module">
import { App } from "${origin}/mcp/app-with-deps.js";
const root = document.getElementById("root");
const app = new App({ name: "Lineage", version: "1.0.0" });
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pct = (x) => (x * 100).toFixed(1) + "%";
const col = (i) => (i < 0 ? "var(--bm)" : "var(--b" + (i % 6) + ")");
let vm = null; const back = [];

function theme(ctx) {
  if (!ctx) return;
  if (ctx.theme) document.documentElement.dataset.theme = ctx.theme;
  const v = ctx.styles && ctx.styles.variables;
  if (v) for (const k of ["--font-sans", "--font-mono"]) if (v[k]) document.documentElement.style.setProperty(k, v[k]);
}

function render() {
  if (!vm) return;
  const s = vm.stats;
  const tiles = [["REFS", s.refs], ["RESOLVED", s.resolved], ["INFLUENTIAL", s.influential], ["BRANCHES", s.branches], ["OLDEST", s.oldest ?? "—"], ["HHI", s.hhi.toFixed(2)]];
  let pane = "";
  if (vm.tab === "graph") pane = vm.svg;
  if (vm.tab === "blame") {
    const max = Math.max(1, ...vm.people.map((p) => p.score));
    pane = vm.people.length ? vm.people.map((p, i) => '<div class="row mono"><span class="mu">' + (i + 1) + '</span><span title="' + esc(p.math) + '">' + esc(p.name) + '</span><span class="bar"><i style="width:' + (100 * p.score / max) + '%;background:var(--ac)"></i></span><span class="r">' + pct(p.stake) + "</span></div>").join("") : '<div class="msg">No author data for these references.</div>';
  }
  if (vm.tab === "stakes") {
    pane = '<div class="cap">' + vm.branches.map((b) => '<i title="' + esc(b.name) + " " + pct(b.stake) + '" style="width:' + (100 * b.stake) + "%;background:" + col(b.color) + '"></i>').join("") + "</div>" +
      vm.branches.map((b) => '<div class="row mono"><span style="color:' + col(b.color) + '">●</span><span>' + esc(b.name) + '</span><span class="mu">' + b.points + " pts · " + b.count + ' refs</span><span class="r">' + pct(b.stake) + "</span></div>").join("");
  }
  root.innerHTML =
    '<div class="top"><div><div class="kick mono"><b>HEAD</b> ' + esc(vm.arxivId || vm.key) + " · " + (vm.year ?? "") + "</div><h1>" + esc(vm.title) + '</h1><div class="au">' + esc(vm.authors) + "</div></div>" +
    '<div class="tabs" role="tablist">' + [["graph", "log --graph"], ["blame", "blame"], ["stakes", "stakes"]].map(([t, l]) => '<button class="tab" role="tab" data-tab="' + t + '" aria-selected="' + (vm.tab === t) + '">' + l + "</button>").join("") + "</div></div>" +
    '<div class="stats mono">' + tiles.map(([k, v]) => '<div class="st"><div class="k">' + k + '</div><div class="v">' + v + "</div></div>").join("") + "</div>" +
    '<div class="pane">' + pane + "</div>" +
    '<div class="foot mono"><span>' + (vm.tab === "graph" ? "Click a paper to open its own lineage" : "Points = 1 + 2·influential + 1·methodology") + (back.length ? ' · <button class="btn" data-act="back">↩ back</button>' : "") + '</span><button class="btn ac" data-act="open">Open in Lineage ↗</button></div>';
}

async function checkout(arxivId) {
  back.push(vm);
  root.innerHTML = '<div class="msg"><span class="spin"></span>Building the lineage of ' + esc(arxivId) + "…</div>";
  try {
    const r = await app.callServerTool({ name: "paper_map", arguments: { arxivId } });
    if (r.isError || !r.structuredContent) throw new Error((r.content && r.content[0] && r.content[0].text) || "No graph");
    vm = r.structuredContent; render();
  } catch (e) {
    vm = back.pop(); render();
    root.insertAdjacentHTML("afterbegin", '<div class="msg">Couldn\\'t open ' + esc(arxivId) + ": " + esc(e.message) + "</div>");
  }
}

root.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab],[data-act],[data-arxiv]");
  if (!t) return;
  if (t.dataset.tab) { vm.tab = t.dataset.tab; render(); }
  else if (t.dataset.act === "open") app.openLink({ url: vm.url + (vm.tab === "graph" ? "" : "?tab=" + vm.tab) });
  else if (t.dataset.act === "back") { vm = back.pop(); render(); }
  else if (t.dataset.arxiv) checkout(t.dataset.arxiv);
});
root.addEventListener("keydown", (e) => { const n = e.target.closest && e.target.closest("[data-arxiv]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); checkout(n.dataset.arxiv); } });

app.ontoolresult = (r) => {
  if (r.isError || !r.structuredContent) { root.innerHTML = '<div class="msg">' + esc((r.content && r.content[0] && r.content[0].text) || "Lineage couldn't build this graph.") + "</div>"; return; }
  vm = r.structuredContent; render();
};
app.onhostcontextchanged = theme;
await app.connect();
theme(app.getHostContext());
</script>
</body>
</html>`;
}
