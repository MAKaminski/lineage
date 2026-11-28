import { describe, expect, it } from "vitest";
import { cliCommands } from "../src/commands";
import { help } from "./lineage.ts";

describe("CLI generated from registry", () => {
  it("--help lists every CLI command in the registry, on-grammar", () => {
    const h = help();
    for (const c of cliCommands) {
      expect(h).toContain(`${c.noun} ${c.verb}`);
      expect(`${c.noun} ${c.verb}`).toMatch(/^[a-z]+ [a-z]+$/);
    }
  });
  it("every command names an endpoint and supports --json or --print", () => {
    for (const c of cliCommands) {
      expect(c.endpoint).toBeTruthy();
      expect(c.flags?.some((f) => f.name === "json" || f.name === "print")).toBe(true);
    }
  });
});
