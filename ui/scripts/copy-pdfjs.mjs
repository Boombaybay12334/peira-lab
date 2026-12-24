// Copies the pdf.js support files into public/ so the reader never fetches anything from outside.
import { cpSync, mkdirSync } from "node:fs";
const root = new URL("..", import.meta.url).pathname;
mkdirSync(root + "public/pdfjs", { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(`${root}node_modules/pdfjs-dist/${dir}`, `${root}public/pdfjs/${dir}`, { recursive: true });
}
