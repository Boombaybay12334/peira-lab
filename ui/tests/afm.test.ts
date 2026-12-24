import { describe, expect, it, vi } from "vitest";
import { CSP, frameDocument } from "../src/lib/afm";
import source from "../src/lib/afm-frame.js?raw";

interface Model {
  get(k: string): unknown;
  set(k: string | Record<string, unknown>, v?: unknown): void;
  on(n: string, fn: (...a: unknown[]) => void): void;
  off(n?: string, fn?: (...a: unknown[]) => void): void;
  save_changes(): void;
  send(c: unknown): void;
}
type Host = { model: Model; receive(c: Record<string, unknown>): void; message(c: unknown): void };
const { createModel, startWidget } = new Function(`${source}\nreturn { createModel, startWidget };`)() as {
  createModel: (s: Record<string, unknown>, post: (m: unknown) => void) => Host;
  startWidget: (w: unknown, model: unknown, el: unknown, signal: unknown) => Promise<void>;
};

describe("AFM model", () => {
  it("notifies on change and posts only what was saved", () => {
    const post = vi.fn();
    const { model } = createModel({ lr: 0.1 }, post);
    const seen = vi.fn();
    model.on("change:lr", seen);
    model.set("lr", 0.1);
    expect(seen).not.toHaveBeenCalled();
    model.set("lr", 0.5);
    expect(model.get("lr")).toBe(0.5);
    expect(seen).toHaveBeenCalledWith(model, 0.5);
    expect(post).not.toHaveBeenCalled();
    model.save_changes();
    model.save_changes();
    expect(post.mock.calls).toEqual([[{ type: "save", changes: { lr: 0.5 } }]]);
  });
  it("carries messages both ways and unsubscribes", () => {
    const post = vi.fn();
    const host = createModel({}, post);
    const custom = vi.fn();
    host.model.on("msg:custom", custom);
    host.message({ a: 1 });
    host.model.send("hi");
    host.model.off("msg:custom", custom);
    host.message({ a: 2 });
    expect(custom).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({ type: "msg", content: "hi" });
    host.receive({ x: 1 });
    host.model.save_changes();
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("accepts an object or a factory, initialising first", async () => {
    const order: string[] = [];
    const widget = { initialize: () => void order.push("init"), render: () => void order.push("render") };
    await startWidget(widget, {}, {}, {});
    await startWidget(async () => widget, {}, {}, {});
    expect(order).toEqual(["init", "render", "init", "render"]);
    await expect(startWidget({}, {}, {}, {})).rejects.toThrow("render");
  });
  it("builds a frame with no network", () => {
    const doc = frameDocument();
    expect(doc).toContain(`content="${CSP}"`);
    expect(CSP).toMatch(/^default-src 'none'/);
    expect(CSP).not.toMatch(/https?:|connect-src/);
    expect(doc.match(/<\/script>/g)).toHaveLength(1);
  });
});
