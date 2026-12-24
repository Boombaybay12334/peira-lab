/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { buildFrame } from "./src/lib/frame-document.js";

const engine = { target: "http://127.0.0.1:4777", changeOrigin: true };

const frame = () => buildFrame(readFileSync(new URL("./src/lib/afm-frame.js", import.meta.url), "utf8"));
const instrumentFrame: Plugin = {
  name: "instrument-frame",
  configureServer: (s) => void s.middlewares.use("/instrument-frame.html", (_q, r) => void r.setHeader("Content-Type", "text/html").end(frame())),
  generateBundle() { this.emitFile({ type: "asset", fileName: "instrument-frame.html", source: frame() }); },
};

export default defineConfig({
  base: "/",
  plugins: [react(), instrumentFrame],
  build: { outDir: "../engine/peira/web", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { "/api": engine, "/instruments": engine } },
  test: { include: ["tests/**/*.test.ts"] },
});
