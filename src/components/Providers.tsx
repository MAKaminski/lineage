"use client";

import { ThemeProvider, useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { byId, commands } from "@/commands";
import dynamic from "next/dynamic";
import { track } from "@/lib/analytics";

// cmdk loads only when ⌘K opens (keeps ~20 KB gzip off first load)
const Palette = dynamic(() => import("./Palette").then((m) => m.Palette), { ssr: false });

type Handler = () => void;
interface Ctx {
  run: (id: string) => void;
  register: (handlers: Record<string, Handler>) => () => void;
  available: (id: string) => boolean;
  openPalette: () => void;
  toast: (msg: string) => void;
}
const CommandCtx = createContext<Ctx | null>(null);
export const useCommands = () => {
  const c = useContext(CommandCtx);
  if (!c) throw new Error("useCommands outside Providers");
  return c;
};

/** Registry-driven shortcuts: the key for each command comes from commands.ts, never hard-coded here. */
function useShortcuts(run: (id: string) => void, available: (id: string) => boolean, openPalette: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const cmd = commands.find((c) => c.surfaces.includes("shortcut") && c.shortcut && c.shortcut !== "⌘K" && c.shortcut === e.key);
      if (cmd && available(cmd.id)) { e.preventDefault(); run(cmd.id); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, available, openPalette]);
}

function CommandProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const handlers = useRef<Record<string, Handler>[]>([]);
  const [, bump] = useState(0);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 1800);
  }, []);

  const global = useMemo<Record<string, Handler>>(() => ({
    "app.theme": () => setTheme(resolvedTheme === "light" ? "dark" : "light"),
    "app.home": () => router.push("/"),
    "highlights.list": () => router.push("/#trending"),
    "app.about": () => router.push("/about"),
    "app.publish": () => router.push("/publish"),
    "app.palette": () => setOpen(true),
  }), [router, resolvedTheme, setTheme]);

  const find = useCallback((id: string): Handler | undefined => {
    for (let i = handlers.current.length - 1; i >= 0; i--) if (handlers.current[i][id]) return handlers.current[i][id];
    return global[id];
  }, [global]);

  const ctx = useMemo<Ctx>(() => ({
    run: (id) => {
      const c = byId(id);
      const h = find(id);
      if (!h) return;
      track("command_run", { command_id: c.id, noun: c.noun, verb: c.verb });
      h();
    },
    available: (id) => !!find(id),
    register: (h) => {
      handlers.current.push(h);
      bump((x) => x + 1);
      return () => { handlers.current = handlers.current.filter((x) => x !== h); bump((x) => x + 1); };
    },
    openPalette: () => setOpen(true),
    toast,
  }), [find, toast]);

  useShortcuts(ctx.run, ctx.available, ctx.openPalette);

  return (
    <CommandCtx.Provider value={ctx}>
      {children}
      {open && <Palette onClose={() => setOpen(false)} />}
      {msg && <div className="toast" role="status">{msg}</div>}
    </CommandCtx.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="data-theme" defaultTheme="dark" enableSystem={false} disableTransitionOnChange>
      <CommandProvider>{children}</CommandProvider>
    </ThemeProvider>
  );
}
