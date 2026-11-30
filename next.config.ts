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
};

export default nextConfig;
