import frameScript from "./afm-frame.js?raw";

export const CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob: data:; style-src 'unsafe-inline'; img-src data: blob:";

const FRAME_STYLE = `
:root{color-scheme:dark;--ground:#1b120d;--raised:#261a13;--line:#3d2c21;--text:#f1e4ce;--quiet:#c3ae92;--amber:#e8a063}
:root[data-theme=day]{color-scheme:light;--ground:#efe3cf;--raised:#f7eedd;--line:#d3c0a2;--text:#2a1b12;--quiet:#6d5644;--amber:#a4551c}
html,body{margin:0;height:100%;background:transparent;color:var(--text);font:15px system-ui,sans-serif}
#el{box-sizing:border-box;min-height:100%;padding:12px}
button,input,select{font:inherit;color:inherit;background:var(--raised);border:1px solid var(--line);border-radius:4px}
input[type=range]{accent-color:var(--amber);border:0;background:none}
:focus-visible{outline:2px solid var(--amber);outline-offset:2px}`;

export function frameDocument(): string {
  const script = `${frameScript}\nbootFrame(window);`.replace(/<\/script/gi, "<\\/script");
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${FRAME_STYLE}</style></head><body><div id="el"></div><script>${script}</script></body></html>`;
}

export type FromFrame =
  | { peira: "instrument"; type: "ready" | "rendered" }
  | { peira: "instrument"; type: "save"; changes: Record<string, unknown> }
  | { peira: "instrument"; type: "msg"; content: unknown }
  | { peira: "instrument"; type: "error"; message: string };

export function isFromFrame(data: unknown): data is FromFrame {
  return typeof data === "object" && data !== null && (data as { peira?: unknown }).peira === "instrument";
}
