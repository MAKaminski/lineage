"use client";

import { useCommands } from "./Providers";

export function PaletteHint() {
  const { openPalette } = useCommands();
  return <button className="kbd" style={{ padding: "4px 8px", fontSize: 13 }} onClick={openPalette} aria-label="Open command palette">⌘K</button>;
}
