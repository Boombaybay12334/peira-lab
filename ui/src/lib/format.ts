import { api } from "../api";
import type { LabEvent, Session } from "../types";

const LOCALE = "en-GB";
const weekday = new Intl.DateTimeFormat(LOCALE, { weekday: "long" });
const dayMonth = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long" });
const dayMonthYear = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", year: "numeric" });

export function clock(ts: string | Date): string {
  const d = new Date(ts);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Twelve-hour, for use under a heading that already says morning or evening. */
export function shortClock(ts: string): string {
  const d = new Date(ts);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function daysBetween(a: Date, b: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(b) - day(a)) / 86_400_000);
}

export function partOfDay(d: Date): string {
  const h = d.getHours();
  if (h < 5) return "night";
  if (h < 12) return "morning";
  if (h < 17) return "afternoon";
  if (h < 22) return "evening";
  return "night";
}

/** "today", "yesterday", "Tuesday", "3 November", "3 November 2025". */
export function dayName(ts: string, now = new Date()): string {
  const d = new Date(ts);
  const ago = daysBetween(d, now);
  if (ago === 0) return "today";
  if (ago === 1) return "yesterday";
  if (ago > 1 && ago < 7) return weekday.format(d);
  return d.getFullYear() === now.getFullYear() ? dayMonth.format(d) : dayMonthYear.format(d);
}

export function when(ts: string, now = new Date()): string {
  return `${dayName(ts, now)}, ${clock(ts)}`;
}

export const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** Chapter heading: "Friday evening, 9:40 to 11:05". */
export function sessionTitle(s: Pick<Session, "start" | "end">, now = new Date()): string {
  // Small hours belong to the evening before.
  const d = new Date(s.start);
  const part = partOfDay(d);
  const shown = new Date(d.getTime() - (d.getHours() < 5 ? 5 * 3_600_000 : 0));
  const ago = daysBetween(shown, now);
  const day = ago >= 0 && ago < 7 ? weekday.format(shown)
    : shown.getFullYear() === now.getFullYear() ? `${weekday.format(shown)} ${dayMonth.format(shown)}`
    : dayMonthYear.format(shown);
  const start = shortClock(s.start);
  const end = shortClock(s.end);
  return `${day} ${part}, ${start === end ? start : `${start} to ${end}`}`;
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** A web link that opens the video at that second. Only http and https are allowed. */
export function videoLink(url: string | null | undefined, second?: number | null): string | null {
  const safe = safeUrl(url);
  if (!safe) return null;
  const u = new URL(safe);
  const s = Math.floor(second ?? 0);
  if (s <= 0) return u.href;
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) u.searchParams.set("t", `${s}s`);
  else u.hash = `t=${s}`;
  return u.href;
}

export const isPicturePath = (path: string) => /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(path);

/** Picture of a moment: the kept capture, or the first picture added to it. */
export function momentPicture(e: Pick<LabEvent, "capture" | "files">): string | null {
  const path = e.capture || e.files?.find(isPicturePath);
  return path ? api.captureUrl(path) : null;
}

/** "added by claude", for anything an agent put there. */
export const agentLabel = (by: string | undefined) => (by?.startsWith("agent:") ? `added by ${by.slice(6)}` : "");

/** One moment said in words, for "Where you left off". */
export function inWords(e: LabEvent): string {
  const page = e.source.page;
  const who = e.by?.startsWith("agent:") ? capital(e.by.slice(6)) : "You";
  switch (e.kind) {
    case "kept":
      return page ? `${who} kept page ${page}` : `${who} kept a ${e.source.type === "web" ? "web page" : "picture"}`;
    case "read": {
      const [a, b] = e.source.pages ?? [page ?? 0, page ?? 0];
      const verb = e.likely ? `${who} probably read` : `${who} read`;
      return a === b ? `${verb} page ${a}` : `${verb} pages ${a} to ${b}`;
    }
    case "watched":
      return `${who} watched up to ${duration(e.source.second ?? 0)}`;
    case "ran":
      return `${who} ran some code`;
    case "broke":
      return "Some code broke";
    case "fixed":
      return `${who} fixed some code`;
    case "wrote":
      return `${who} wrote a line`;
  }
}

export function eventLabel(e: LabEvent): string {
  const agent = agentLabel(e.by);
  return `${inWords(e)}, ${when(e.ts)}${agent ? `, ${agent}` : ""}`;
}

export const isCaptionFile = (name: string) => /\.(srt|vtt|txt)$/i.test(name);
