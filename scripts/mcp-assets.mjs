// Copies the MCP Apps bridge (App class, dependencies bundled) into public/mcp/ so the in-chat view loads it from our own origin.
// Runs before `next build` and `next dev`. Output is git-ignored.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const src = createRequire(import.meta.url).resolve("@modelcontextprotocol/ext-apps/app-with-deps");
mkdirSync("public/mcp", { recursive: true });
copyFileSync(src, "public/mcp/app-with-deps.js");
console.error(`mcp-assets: ${src} → public/mcp/app-with-deps.js`);
