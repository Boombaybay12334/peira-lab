import { build } from "esbuild";
import { Resvg } from "@resvg/resvg-js";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...p) => path.join(root, ...p);

/**
 * @param {{browser?: "chrome"|"firefox", out: string, api?: string, test?: boolean, readMs?: number}} o
 */
export async function buildExtension({ browser = "chrome", out, api = "http://127.0.0.1:4777", test = false, readMs = 30000 }) {
  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, "icons"), { recursive: true });
  await build({
    entryPoints: { background: at("src/background.ts"), content: at("src/content/content.ts"), popup: at("src/popup/popup.ts") },
    bundle: true, format: "iife", target: browser === "firefox" ? "firefox128" : "chrome116",
    outdir: out, logLevel: "warning", charset: "utf8",
    define: { __API__: JSON.stringify(api), __TEST__: String(test), __READ_MS__: String(readMs) },
  });
  for (const f of ["popup.html", "popup.css"]) await cp(at("src/popup", f), path.join(out, f));
  const svg = await readFile(at("icons/icon.svg"), "utf8");
  for (const size of [16, 32, 48, 128]) {
    const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
    await writeFile(path.join(out, "icons", `icon${size}.png`), png);
  }
  const manifest = JSON.parse(await readFile(at(browser === "firefox" ? "manifest.firefox.json" : "manifest.json"), "utf8"));
  const u = new URL(api);
  manifest.host_permissions = [`${u.protocol}//${u.host}/*`];
  // Test builds hold every site up front: a headless browser cannot click a permission prompt or grant activeTab.
  if (test) manifest.host_permissions.push("<all_urls>");
  await writeFile(path.join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const browser of ["chrome", "firefox"]) await buildExtension({ browser, out: at("dist", browser) });
  console.log("built dist/chrome and dist/firefox");
}
