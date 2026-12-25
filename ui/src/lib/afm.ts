import frameScript from "./afm-frame.js?raw";
import { buildFrame, CSP } from "./frame-document.js";

export { CSP };
export const frameDocument = (): string => buildFrame(frameScript);

export type FromFrame =
  | { peira: "instrument"; type: "ready" }
  | { peira: "instrument"; type: "rendered"; height?: number }
  | { peira: "instrument"; type: "save"; changes: Record<string, unknown> }
  | { peira: "instrument"; type: "msg"; content: unknown }
  | { peira: "instrument"; type: "credits"; sources: string[]; guessed: string[] }
  | { peira: "instrument"; type: "still"; data: string; message?: string }
  | { peira: "instrument"; type: "error"; message: string };

export function isFromFrame(data: unknown): data is FromFrame {
  return typeof data === "object" && data !== null && (data as { peira?: unknown }).peira === "instrument";
}
