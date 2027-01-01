import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    // Some tests write real files, which takes long on a busy disk.
    testTimeout: 20_000,
    // Not a folder, so a test that forgets to use a library of its own fails, and never opens yours.
    env: { OPENCHALK_DATA_DIR: fileURLToPath(import.meta.url) },
  },
});
