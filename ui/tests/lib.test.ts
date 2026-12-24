import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, query } from "../src/api";
import { addRunPart, beside, savedOutput } from "../src/lib/canvas";
import { duration, momentPicture, sessionTitle, videoLink } from "../src/lib/format";
import { ReadClock } from "../src/lib/readclock";
import { Saver } from "../src/lib/saver";
import { snippetParts } from "../src/lib/snippet";

const reply = (body: string, status = 200, type = "application/json") => new Response(body, { status, headers: { "content-type": type } });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("api", () => {
  it("builds queries and skips empty values", () => {
    expect(query({ q: "a b", trail: undefined, since: "", limit: 5 })).toBe("?q=a+b&limit=5");
  });
  it("sends json and reads the plain error sentence", async () => {
    const f = vi.fn().mockResolvedValue(reply('{"detail":"That trail is gone."}', 404));
    vi.stubGlobal("fetch", f);
    await expect(api.note("x", "hi")).rejects.toMatchObject({ message: "That trail is gone.", status: 404 });
    expect(f.mock.calls[0]![0]).toBe("/api/notes");
    expect(f.mock.calls[0]![1].body).toBe('{"trail":"x","text":"hi"}');
  });
  it("calls a dead engine offline, including a proxy with nothing behind it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("no")));
    await expect(api.state()).rejects.toSatisfy((e: ApiError) => e.offline && /peira start/.test(e.message));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply("", 500, "text/plain")));
    await expect(api.state()).rejects.toSatisfy((e: ApiError) => e.offline);
  });
  it("serves pictures from the captures path", () => {
    expect(api.captureUrl("captures/2026-12/e a.jpg")).toBe("/api/captures/2026-12/e%20a.jpg");
    expect(momentPicture({ capture: null, files: ["captures/2026-12/a.pdf", "captures/2026-12/b.png"] })).toBe("/api/captures/2026-12/b.png");
  });
});

describe("words", () => {
  it("names a sitting by its evening", () => {
    const now = new Date(2026, 11, 27, 12);
    const s = { start: new Date(2026, 11, 25, 21, 40).toISOString(), end: new Date(2026, 11, 25, 23, 5).toISOString() };
    expect(sessionTitle(s, now)).toBe("Friday evening, 9:40 to 11:05");
  });
  it("formats video time and links, refusing script addresses", () => {
    expect(duration(3754)).toBe("1:02:34");
    expect(videoLink("https://www.youtube.com/watch?v=a", 90)).toBe("https://www.youtube.com/watch?v=a&t=90s");
    expect(videoLink("https://example.org/v", 90)).toBe("https://example.org/v#t=90");
    expect(videoLink("javascript:alert(1)", 1)).toBeNull();
  });
  it("allows only mark in snippets", () => {
    expect(snippetParts('a &lt;b <mark>c</mark><img src=x onerror=1>')).toEqual([
      { text: "a <b ", mark: false },
      { text: "c", mark: true },
      { text: "<img src=x onerror=1>", mark: false },
    ]);
  });
});

describe("bench", () => {
  it("folds run messages and saved runs", () => {
    let out = addRunPart({ running: true }, { part: "stream", text: "a" });
    out = addRunPart(out, { part: "stream", text: "b" });
    out = addRunPart(out, { part: "image", data: "/9j/xx", mime: "image/jpeg" });
    out = addRunPart(out, { part: "done" });
    expect(out).toEqual({ running: false, stream: "ab", images: ["data:image/jpeg;base64,/9j/xx"] });
    expect(savedOutput({ output: "x", error: "" })).toEqual({ stream: "x" });
  });
  it("finds the page beside a cell", () => {
    const node = (id: string, page: number) => ({ id, type: "file" as const, x: 0, y: 0, width: 1, height: 1, peira: { kind: "page" as const, doc: "d", page } });
    const nodes = [node("a", 1), node("b", 2)];
    expect(beside({ nodes, edges: [] }, "c")).toBeUndefined();
    expect(beside({ nodes, edges: [{ id: "e", fromNode: "b", toNode: "c" }] }, "c")).toEqual({ doc: "d", page: 2 });
  });
});

describe("autosave", () => {
  it("retries until it lands and keeps edits made while saving", async () => {
    vi.useFakeTimers();
    let fail = true;
    let release = () => {};
    const save = vi.fn(() => (fail ? Promise.reject(new Error("no")) : new Promise<void>((r) => (release = r))));
    const saver = new Saver(save, () => {}, 10, 50);
    saver.touch();
    await vi.advanceTimersByTimeAsync(10);
    expect(saver.state).toBe("failed");
    expect(saver.dirty).toBe(true);
    fail = false;
    await vi.advanceTimersByTimeAsync(50);
    saver.touch(); // while the save is still in flight
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.dirty).toBe(false);
    expect(save).toHaveBeenCalledTimes(3);
  });
});

describe("reading time", () => {
  it("counts only visible, attended seconds", () => {
    const sent: [number, number][] = [];
    const clock = new ReadClock((p, s) => sent.push([p, s]));
    clock.stir(0);
    for (let t = 1; t <= 10; t++) clock.tick(5, t * 1000, t <= 6);
    clock.tick(6, 11_000, true);
    for (let t = 200; t < 210; t++) clock.tick(6, t * 1000, true); // nobody there
    clock.flush();
    expect(sent).toEqual([[5, 6]]);
  });
});
