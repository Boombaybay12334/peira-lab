/** Keeps that could not reach the Lab wait here. Nothing already waiting is ever pushed out. */

export const MAX_ITEMS = 200;
export const MAX_BYTES = 100 * 1024 * 1024;
/** Reading records may use at most this many places, so there is always room for key presses. */
export const MAX_READS = 100;

export interface Item {
  id?: number;
  path: "/api/keep/video" | "/api/keep/web" | "/api/read/web";
  body: Record<string, unknown>;
  ts: number;
  size: number;
  /** Typed in the popup before the item reached the Lab. */
  caption?: string;
  /** Set when the Lab turned the item down; it stays until the person decides. */
  refused?: string;
}

export class QueueFull extends Error {
  constructor() { super("The waiting list is full"); }
}

export class Queue {
  private db: Promise<IDBDatabase> | null = null;
  constructor(private name = "peira-queue", private maxItems = MAX_ITEMS, private maxBytes = MAX_BYTES, private maxReads = MAX_READS) {}

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(this.name, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("q", { keyPath: "id", autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("q", mode);
      const req = fn(tx.objectStore("q"));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  all(): Promise<Item[]> { return this.run("readonly", (s) => s.getAll() as IDBRequest<Item[]>); }
  remove(id: number) { return this.run("readwrite", (s) => s.delete(id)); }
  put(item: Item) { return this.run("readwrite", (s) => s.put(item)); }

  private adding: Promise<unknown> = Promise.resolve();

  add(path: Item["path"], body: Record<string, unknown>): Promise<number> {
    const next = this.adding.then(async () => {
      const items = await this.all();
      const size = new TextEncoder().encode(JSON.stringify(body)).length;
      const used = items.reduce((n, i) => n + i.size, 0);
      const reads = items.filter((i) => i.path === "/api/read/web").length;
      if (items.length >= this.maxItems || used + size > this.maxBytes) throw new QueueFull();
      if (path === "/api/read/web" && reads >= this.maxReads) throw new QueueFull();
      return (await this.run("readwrite", (s) => s.add({ path, body, size, ts: Date.now() } satisfies Item))) as number;
    });
    this.adding = next.catch(() => {});
    return next;
  }
}
