import posthog from "posthog-js";

/**
 * IN.analytics.init: PostHog product analytics, client side (Next.js runs this before hydration).
 * Optional by design: with no token (local dev, CI, e2e) nothing loads and every track() is a no-op.
 * Events go through the /ingest rewrite (next.config.ts) so tracker blockers drop fewer of them.
 */
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (token) {
  posthog.init(token, {
    api_host: "/ingest",
    ui_host: "https://us.posthog.com",
    defaults: "2026-05-30",
    capture_exceptions: true,
    debug: process.env.NODE_ENV === "development",
  });
  // The PostHog project is shared with other apps: every Lineage event carries app=lineage.
  posthog.register({ app: "lineage" });
} else if (process.env.NODE_ENV === "development") {
  console.error("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured");
}
