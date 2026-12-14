import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Pin the Turbopack root so a lockfile in a parent directory is not inferred.
  turbopack: { root: path.resolve(".") },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Nothing may frame the app (clickjacking on Approve buttons).
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
