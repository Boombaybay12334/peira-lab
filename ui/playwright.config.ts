import { defineConfig } from "@playwright/test";

// The smoke test drives the built interface, served by the mock engine on its own port.
const port = 4790;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  timeout: 180_000,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    launchOptions: { executablePath: "/usr/bin/google-chrome" },
    viewport: { width: 1360, height: 900 },
  },
  webServer: { command: `node dev/mock-server.mjs`, url: `http://127.0.0.1:${port}/api/state`, env: { PORT: String(port) }, reuseExistingServer: false },
});
