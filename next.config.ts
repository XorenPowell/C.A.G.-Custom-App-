import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the workspace root — there is a stray lockfile in the home directory
  // that Turbopack would otherwise try to treat as the project root.
  turbopack: {
    root: path.resolve(import.meta.dirname),
  },
  // One server, one cookie jar per host: each role signs in on its own host
  // so all four stay signed in side by side during development.
  allowedDevOrigins: ["worker.localhost", "customer.localhost", "admin.localhost"],
  // Photos and PDFs go through server actions, which refuse bodies over 1 MB
  // by default. A phone photo is often bigger.
  experimental: {
    // Revisited screens show their cached content at once; AutoRefresh and
    // server actions still bring the data up to date.
    staleTimes: { dynamic: 30 },
    serverActions: {
      bodySizeLimit: "12mb",
    },
  },
};

export default nextConfig;
