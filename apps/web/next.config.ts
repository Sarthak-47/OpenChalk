import path from "node:path";
import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/** Pages load nothing from other sites, so text in a source cannot phone home through an image or a script. */
const CSP = [
  "default-src 'self'",
  // wasm-unsafe-eval lets Python run in the Code pages. It does not allow eval.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' blob:${dev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  // An app from the Microsoft Store cannot write to its own folder, so built pages are cached in memory only.
  experimental: { isrFlushToDisk: false },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: CSP },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    },
  ],
  // Standalone output keeps the Docker image small; "npm start" does not use it.
  output: process.env.OPENCHALK_STANDALONE ? "standalone" : undefined,
  // Monorepo root, so tracing finds hoisted node_modules.
  outputFileTracingRoot: path.resolve(process.cwd(), "../.."),
  // A student's library must never end up inside a build.
  outputFileTracingExcludes: { "/*": ["**/data/**", "**/.cache/**", "**/.venv/**", "services/**", "design/**"] },
};

export default nextConfig;
