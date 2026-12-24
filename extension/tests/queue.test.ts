import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { Queue, QueueFull } from "../src/queue";

describe("waiting list", () => {
  it("keeps order and survives a new instance", async () => {
    const q = new Queue("t1");
    await q.add("/api/keep/web", { n: 1 });
    await q.add("/api/keep/web", { n: 2 });
    const again = new Queue("t1");
    const items = await again.all();
    expect(items.map((i) => i.body.n)).toEqual([1, 2]);
    await again.remove(items[0]!.id!);
    expect((await again.all()).length).toBe(1);
  });
  it("refuses the new item when full and drops nothing old", async () => {
    const q = new Queue("t2", 2);
    await q.add("/api/keep/web", { n: 1 });
    await q.add("/api/keep/web", { n: 2 });
    await expect(q.add("/api/keep/web", { n: 3 })).rejects.toBeInstanceOf(QueueFull);
    expect((await q.all()).map((i) => i.body.n)).toEqual([1, 2]);
  });
  it("limits by size, and counts two adds at once", async () => {
    const bytes = new Queue("t3", 10, 100);
    await expect(bytes.add("/api/keep/web", { text: "x".repeat(200) })).rejects.toBeInstanceOf(QueueFull);
    const q = new Queue("t4", 1);
    const r = await Promise.allSettled([q.add("/api/keep/web", {}), q.add("/api/keep/web", {})]);
    expect(r.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
  });
  it("holds places back for key presses", async () => {
    const q = new Queue("t5", 3, 1e6, 1);
    await q.add("/api/read/web", {});
    await expect(q.add("/api/read/web", {})).rejects.toBeInstanceOf(QueueFull);
    await q.add("/api/keep/web", {});
  });
});
