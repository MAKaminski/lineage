import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  skipTrailingSlashRedirect: true, // PostHog's API uses trailing slashes (IN.analytics.init)
  async rewrites() {
    // PostHog through our own origin: fewer events lost to tracker blockers.
    return [
      { source: "/ingest/static/:path*", destination: "https://us-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/array/:path*", destination: "https://us-assets.i.posthog.com/array/:path*" },
      { source: "/ingest/:path*", destination: "https://us.i.posthog.com/:path*" },
    ];
  },
  async headers() {
    // The MCP App view runs in the host's sandboxed iframe (another origin) and imports the bridge as a module: needs CORS.
    return [{ source: "/mcp/:file+", headers: [{ key: "access-control-allow-origin", value: "*" }, { key: "cache-control", value: "public, max-age=86400" }] }];
  },
  async redirects() {
    return [{ source: "/pdf/:id*", destination: "/abs/:id*", permanent: true }]; // 308, URL swap on PDF links
  },
};

export default nextConfig;
