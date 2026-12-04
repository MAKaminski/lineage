import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { mcpCommands, mcpToolName } from "@/commands";

const rpc = async (method: string, params: Record<string, unknown> = {}) => {
  const r = await POST(new Request("http://x/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
  const text = await r.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(line ? line.slice(6) : text).result;
};

afterEach(() => vi.unstubAllGlobals());

describe("MCP /mcp (registry → tools)", () => {
  it("lists one tool per mcp command; paper_* carry the ui:// view", async () => {
    const { tools } = await rpc("tools/list");
    expect(tools.map((t: { name: string }) => t.name).sort()).toEqual(mcpCommands.map(mcpToolName).sort());
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);
    const ui = tools.filter((t: { _meta?: { ui?: { resourceUri?: string } } }) => t._meta?.ui?.resourceUri === "ui://lineage/paper.html").map((t: { name: string }) => t.name);
    expect(ui.sort()).toEqual(["paper_blame", "paper_map", "paper_stakes"]);
  });

  it("paper_map on a seed: text for the model, view model for the view, 0 upstream calls", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const r = await rpc("tools/call", { name: "paper_map", arguments: { arxivId: "arxiv.org/abs/1706.03762" } });
    expect(r.isError).toBeFalsy();
    expect(r.content[0].text).toMatch(/^Attention is All you Need \(2017\), arXiv 1706\.03762: 41 references/);
    expect(r.structuredContent).toMatchObject({ tab: "graph", arxivId: "1706.03762", stats: { refs: 41, branches: 5 } });
    expect(r.structuredContent.svg).toMatch(/^<svg viewBox="0 0 1100 /);
    expect(JSON.stringify(r.structuredContent).length).toBeLessThan(30_000);
    expect(f).not.toHaveBeenCalled();
  });

  it("paper_stakes opens the stakes tab; stakes sum to 100%", async () => {
    const r = await rpc("tools/call", { name: "paper_stakes", arguments: { arxivId: "1706.03762" } });
    expect(r.structuredContent.tab).toBe("stakes");
    const sum = r.structuredContent.branches.reduce((s: number, b: { stake: number }) => s + b.stake, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
  });

  it("bad id → isError with the parser's message (no throw)", async () => {
    const r = await rpc("tools/call", { name: "paper_map", arguments: { arxivId: "not-a-paper" } });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/not an arXiv id/);
  });

  it("view resource: MCP App HTML, CSP allows only our origin for the bridge", async () => {
    const r = await rpc("resources/read", { uri: "ui://lineage/paper.html" });
    const c = r.contents[0];
    expect(c.mimeType).toBe("text/html;profile=mcp-app");
    expect(c.text).toContain('import { App } from "http://x/mcp/app-with-deps.js"');
    expect(c._meta.ui.csp.resourceDomains).toEqual(["http://x"]);
  });
});
