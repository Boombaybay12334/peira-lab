/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const engine = { target: "http://127.0.0.1:4777", changeOrigin: true };

export default defineConfig({
  base: "/",
  plugins: [react()],
  build: { outDir: "../engine/peira/web", emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { "/api": engine, "/instruments": engine } },
  test: { include: ["tests/**/*.test.ts"] },
});
