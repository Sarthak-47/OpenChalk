import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Standalone output keeps the Docker image small.
  output: "standalone",
  // Monorepo root, so tracing finds hoisted node_modules.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
};

export default nextConfig;
