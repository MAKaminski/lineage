"use client";

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { paletteCommands } from "@/commands";
import { looksLikeFullName, parseArxiv } from "@/lib/parse";
import { useCommands } from "./Providers";

const GROUPS: Record<string, string> = { paper: "PAPER", author: "AUTHOR", view: "THIS VIEW", seeds: "SEEDS", app: "APP" };

/** ⌘K palette — every entry comes from the commands.ts registry. */
export function Palette({ onClose }: { onClose: () => void }) {
  const { run, available } = useCommands();
  const router = useRouter();
  const [q, setQ] = useState("");
  const parsed = parseArxiv(q);
  const go = (fn: () => void) => { onClose(); fn(); };

  const items = paletteCommands.filter((c) => !["paper", "seeds", "author"].includes(c.noun) ? available(c.id) : true);
  const groups = Object.keys(GROUPS).map((g) => [g, items.filter((c) => c.noun === g)] as const).filter(([, cs]) => cs.length);

  return (
    <div className="pal-overlay" onMouseDown={onClose}>
      <div className="pal" onMouseDown={(e) => e.stopPropagation()}>
        <Command label="Command palette" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
          <Command.Input autoFocus value={q} onValueChange={setQ} placeholder="lineage › type a command, paste an arXiv id, or type an author name…" />
          <Command.List>
            <Command.Empty>No matching command.</Command.Empty>
            {parsed.ok && (
              <Command.Group heading="CHECKOUT">
                {(["graph", "blame", "stakes"] as const).map((tab) => (
                  <Command.Item key={tab} value={`checkout ${q} ${tab}`} onSelect={() => go(() => router.push(`/abs/${parsed.id}${tab === "graph" ? "" : `?tab=${tab}`}`))}>
                    <span>lineage paper {tab === "graph" ? "map" : tab} {parsed.id}</span><span className="mu">↵</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
            {groups.map(([g, cs]) => (
              <Command.Group key={g} heading={GROUPS[g]}>
                {cs.map((c) => (
                  <Command.Item
                    key={c.id}
                    value={`${c.title} ${c.noun} ${c.verb}`}
                    onSelect={() => {
                      if (c.noun === "paper" && !available(c.id)) return setQ("arxiv.org/abs/"); // ask for an id
                      if (c.noun === "author") return setQ(""); // ask for a name; the AUTHOR group above takes it
                      go(() => (c.noun === "seeds" ? router.push("/#seeds") : run(c.id)));
                    }}
                  >
                    <span>{c.title}</span>
                    <span className="mu">{c.shortcut ?? `${c.noun} ${c.verb}`}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
            {!parsed.ok && looksLikeFullName(q) && (
              <Command.Group heading="AUTHOR">
                <Command.Item value={`author ${q}`} onSelect={() => go(() => router.push(`/author?q=${encodeURIComponent(q.trim())}`))}>
                  <span>lineage author search {q.trim()}</span><span className="mu">↵</span>
                </Command.Item>
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </div>
    </div>
  );
}
