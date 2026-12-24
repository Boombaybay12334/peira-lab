import { defineConfig } from "vitest/config";

export default defineConfig({
  define: { __API__: JSON.stringify("http://127.0.0.1:4777"), __TEST__: "false", __READ_MS__: "30000" },
  test: { include: ["tests/**/*.test.ts"] },
});
