// Autosave that never loses an edit: debounced, one save at a time, retried until it lands.
export type SaveState = "saved" | "unsaved" | "saving" | "failed";

export class Saver {
  private version = 0;
  private savedVersion = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  state: SaveState = "saved";

  constructor(
    private save: (keepalive: boolean) => Promise<unknown>,
    private onState: (s: SaveState) => void = () => {},
    private wait = 700,
    private retry = 3000,
  ) {}

  get dirty() {
    return this.version !== this.savedVersion;
  }

  private set(s: SaveState) {
    this.state = s;
    this.onState(s);
  }

  touch() {
    this.version++;
    if (!this.running) this.set("unsaved");
    this.schedule(this.wait);
  }

  private schedule(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  async flush(keepalive = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.running && !keepalive) {
      await this.running;
      return this.dirty && this.state !== "failed" ? this.flush() : undefined;
    }
    if (!this.dirty) return;
    const sending = this.version;
    this.set("saving");
    const run = this.save(keepalive).then(
      () => {
        this.savedVersion = Math.max(this.savedVersion, sending);
        this.set(this.dirty ? "unsaved" : "saved");
        if (this.dirty) this.schedule(this.wait);
      },
      () => {
        this.set("failed");
        this.schedule(this.retry);
      },
    );
    this.running = run.finally(() => (this.running = null));
    return this.running;
  }
}
