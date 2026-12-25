// The page an instrument runs in. The build writes it to /instrument-frame.html, which the engine serves with its own, tighter policy.
export const CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline'; img-src data: blob:";

const FRAME_STYLE = `
:root{color-scheme:dark;--ground:#2b3845;--raised:#394551;--line:#4d5760;--text:#f1e4ce;--quiet:#d2bfa3;--amber:#eda868}
:root[data-theme=day]{color-scheme:light;--ground:#a9b9c0;--raised:#c0cbcd;--line:#8c999d;--text:#1d110a;--quiet:#3f2a1b;--amber:#6b1f0d}
html,body{margin:0;height:100%;background:transparent;color:var(--text);font:17px/1.4 "GFS Neohellenic",system-ui,sans-serif;word-spacing:-.06em}
#el{box-sizing:border-box;min-height:100%;padding:12px}
button,input,select{font:inherit;color:inherit;background:var(--raised);border:1px solid var(--line);border-radius:4px}
input[type=range]{accent-color:var(--amber);border:0;background:none}
:focus-visible{outline:2px solid var(--amber);outline-offset:2px}
.scene,.scene body{background:var(--ground);height:auto}
.scene #el{min-height:0;padding:16px}
footer{padding:0 16px 14px;color:var(--quiet);font-size:16px}
footer p{margin:4px 0;overflow-wrap:anywhere}`;

/** @param {string} frameScript */
export function buildFrame(frameScript) {
  const script = `${frameScript}\nbootFrame(window);`.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${FRAME_STYLE}</style></head><body><div id="el"></div><script>${script}</script></body></html>`;
}
