import { after } from "next/server";
import { PostHog } from "posthog-node";

/**
 * MW.analytics.track (server): events with no browser behind them, i.e. MCP tool calls from Claude and other agents.
 * Personless ($process_person_profile: false) with a fresh id per call: there is no user identity to attach,
 * and one shared id would pool every agent into a single fake person.
 * Sent after the response (next/server after()), so it adds 0 ms to the tool call. No-op without a token.
 */
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://us.i.posthog.com";

export interface ServerEvents {
  mcp_tool_called: { tool: string; ok: boolean; ms: number; paper_key?: string; error?: string };
}

export function serverTrack<E extends keyof ServerEvents>(event: E, props: ServerEvents[E]): void {
  if (!token) return;
  const send = async () => {
    const client = new PostHog(token, { host, flushAt: 1, flushInterval: 0 });
    client.capture({ distinctId: crypto.randomUUID(), event, properties: { ...props, app: "lineage", surface: "mcp", $process_person_profile: false } });
    await client.shutdown();
  };
  try {
    after(send);
  } catch {
    void send().catch(() => {}); // outside a request scope (tests): fire and forget
  }
}
