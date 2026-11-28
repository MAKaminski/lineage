import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async redirects() {
    return [{ source: "/pdf/:id*", destination: "/abs/:id*", permanent: true }]; // 308, URL swap on PDF links
  },
};

export default nextConfig;
