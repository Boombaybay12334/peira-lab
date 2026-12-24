import type { Canvas, CanvasEdge, CanvasNode, RunOutput, Side } from "../types";

export const newId = (prefix = "n") => `${prefix}${Math.random().toString(36).slice(2, 10)}`;

export function normalise(canvas: Partial<Canvas> | null | undefined): Canvas {
  return { ...(canvas ?? {}), nodes: canvas?.nodes ?? [], edges: canvas?.edges ?? [] };
}

export function anchor(n: CanvasNode, side: Side): [number, number] {
  if (side === "top") return [n.x + n.width / 2, n.y];
  if (side === "bottom") return [n.x + n.width / 2, n.y + n.height];
  if (side === "left") return [n.x, n.y + n.height / 2];
  return [n.x + n.width, n.y + n.height / 2];
}

export function sidesFor(a: CanvasNode, b: CanvasNode): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? ["right", "left"] : ["left", "right"];
  return dy > 0 ? ["bottom", "top"] : ["top", "bottom"];
}

export function edgePath(a: CanvasNode, b: CanvasNode, e: CanvasEdge): string {
  const [autoFrom, autoTo] = sidesFor(a, b);
  const from = e.fromSide ?? autoFrom;
  const to = e.toSide ?? autoTo;
  const [x1, y1] = anchor(a, from);
  const [x2, y2] = anchor(b, to);
  const pull = Math.max(30, Math.min(120, Math.hypot(x2 - x1, y2 - y1) / 2));
  const off = (s: Side): [number, number] => (s === "left" ? [-pull, 0] : s === "right" ? [pull, 0] : s === "top" ? [0, -pull] : [0, pull]);
  const [a1, b1] = off(from);
  const [a2, b2] = off(to);
  return `M ${x1} ${y1} C ${x1 + a1} ${y1 + b1}, ${x2 + a2} ${y2 + b2}, ${x2} ${y2}`;
}

/** The page a cell sits beside: a connected page node, or the only page on the bench. */
export function beside(canvas: Canvas, nodeId: string): { doc: string; page: number } | undefined {
  const pages = canvas.nodes.filter((n) => n.peira?.kind === "page" && n.peira.doc);
  const linked = pages.find((p) =>
    canvas.edges.some((e) => (e.fromNode === nodeId && e.toNode === p.id) || (e.toNode === nodeId && e.fromNode === p.id)),
  );
  const chosen = linked ?? (pages.length === 1 ? pages[0] : undefined);
  return chosen ? { doc: chosen.peira!.doc!, page: chosen.peira!.page ?? 1 } : undefined;
}

export const imageSrc = (data: string, mime = "image/png") =>
  data.startsWith("data:") || data.startsWith("/api/") ? data : `data:${mime};base64,${data}`;

/** Folds one stream message, or one saved run, into what a cell shows. */
export function addRunPart(prev: RunOutput, msg: Record<string, unknown>): RunOutput {
  const str = (...keys: string[]) => {
    for (const k of keys) if (typeof msg[k] === "string" && msg[k]) return msg[k] as string;
    return "";
  };
  switch (msg.part) {
    case "stream":
      return { ...prev, stream: (prev.stream ?? "") + str("text", "data") };
    case "result":
      return { ...prev, result: str("text", "data", "result") };
    case "image": {
      const data = str("data", "image", "url", "png");
      return data ? { ...prev, images: [...(prev.images ?? []), imageSrc(data, str("mime") || undefined)] } : prev;
    }
    case "error":
      return { ...prev, error: str("traceback", "text", "error", "message") || `${str("ename")}: ${str("evalue")}` };
    case "done":
      return { ...prev, running: false };
    default:
      return prev;
  }
}

export function savedOutput(raw: unknown): RunOutput {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.parts)) return { ...(r.parts as Record<string, unknown>[]).reduce(addRunPart, {} as RunOutput), running: false };
  const out: RunOutput = {};
  if (typeof r.output === "string") out.stream = r.output;
  if (typeof r.text === "string") out.stream = r.text;
  if (typeof r.stream === "string") out.stream = r.stream;
  if (typeof r.result === "string") out.result = r.result;
  if (typeof r.error === "string" && r.error) out.error = r.error;
  if (Array.isArray(r.images)) out.images = (r.images as string[]).map((i) => imageSrc(i));
  return out;
}
