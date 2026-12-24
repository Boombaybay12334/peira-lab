// Counts visible seconds per page for /api/read. Pauses when the window is hidden or nobody stirs.
export const IDLE_MS = 180_000;
export const SEND_EVERY = 30;

export class ReadClock {
  private page = 0;
  private seconds = 0;
  private stirred = 0;

  constructor(private send: (page: number, seconds: number, leaving: boolean) => void) {}

  stir(now: number) {
    this.stirred = now;
  }

  tick(page: number, now: number, visible: boolean) {
    if (page !== this.page) {
      this.flush();
      this.page = page;
    }
    if (!visible || now - this.stirred > IDLE_MS) return;
    this.seconds += 1;
    if (this.seconds >= SEND_EVERY) this.flush();
  }

  /** A glance of a second is not reading, so it is let go. */
  flush(leaving = false) {
    if (this.seconds >= 2) this.send(this.page, this.seconds, leaving);
    this.seconds = 0;
  }
}
