export interface Line { start: number; end: number; text: string }

export const WINDOW_S = 45;
const MAX_CHARS = 6000;

export function plain(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lines within `span` seconds either side, in order, without the repeats of rolling captions. */
export function windowLines(lines: Line[], second: number, span = WINDOW_S): string[] {
  const near = lines
    .filter((l) => l.end >= second - span && l.start <= second + span)
    .sort((a, b) => a.start - b.start);
  const out: string[] = [];
  for (const l of near) {
    const text = plain(l.text);
    if (!text) continue;
    const last = out[out.length - 1];
    if (last !== undefined && text.startsWith(last)) out[out.length - 1] = text;
    else if (!out.slice(-4).some((o) => o === text || o.endsWith(text))) out.push(text);
  }
  return out;
}

export function joinCaptions(lines: string[]): string {
  return lines.join("\n").slice(0, MAX_CHARS);
}

/** Lines seen on screen while the video played. */
export class CaptionBuffer {
  private lines: Line[] = [];
  constructor(private cap = 2000) {}

  add(second: number, text: string): void {
    const t = plain(text);
    if (!t) return;
    // Same line still on screen: stretch it instead of adding it again.
    for (let i = this.lines.length - 1; i >= Math.max(0, this.lines.length - 4); i--) {
      const l = this.lines[i]!;
      if (second >= l.start - 1 && second <= l.end + 2 && (t.startsWith(l.text) || l.text === t)) {
        l.text = t;
        l.end = Math.max(l.end, second);
        return;
      }
    }
    this.lines.push({ start: second, end: second, text: t });
    if (this.lines.length > this.cap) this.lines.shift();
  }

  all(): Line[] { return this.lines.slice(); }
  clear(): void { this.lines = []; }
}

export function stampSeconds(stamp: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s*$/.exec(stamp);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
