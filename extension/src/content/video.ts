import { CaptionBuffer, joinCaptions, type Line, WINDOW_S, windowLines } from "../captions";
import { videoScore } from "../choose";
import type { Probe, VideoData } from "../types";
import { urlAtTime } from "../url";
import { deepAll, onScreenCaption, transcriptLines } from "./adapters";

const MAX_WIDTH = 1280;

function visibleRect(el: Element) {
  const r = el.getBoundingClientRect();
  const x = Math.max(0, r.left), y = Math.max(0, r.top);
  return { x, y, width: Math.max(0, Math.min(innerWidth, r.right) - x), height: Math.max(0, Math.min(innerHeight, r.bottom) - y) };
}

function probeOf(v: HTMLVideoElement): Probe {
  const s = getComputedStyle(v);
  const unseen = s.visibility === "hidden" || s.display === "none" || s.opacity === "0";
  const r = visibleRect(v);
  return {
    url: location.href,
    hasVideo: v.readyState > 0 || v.currentTime > 0,
    playing: !v.paused && !v.ended,
    muted: v.muted || v.volume === 0,
    decorative: v.loop && v.muted && !v.controls,
    visibleArea: unseen ? 0 : r.width * r.height,
    viewportArea: innerWidth * innerHeight,
    time: v.currentTime,
  };
}

export function mainVideo(): HTMLVideoElement | null {
  let best: HTMLVideoElement | null = null, top = 0;
  for (const v of deepAll<HTMLVideoElement>("video")) {
    const score = videoScore(probeOf(v));
    if (score > top) { top = score; best = v; }
  }
  return best;
}

export function probe(): Probe {
  const v = mainVideo();
  if (v) return probeOf(v);
  return { url: location.href, hasVideo: false, playing: false, muted: false, decorative: false, visibleArea: 0, viewportArea: innerWidth * innerHeight, time: 0 };
}

const buffers = new WeakMap<HTMLVideoElement, { src: string; buffer: CaptionBuffer }>();
let timer: number | undefined;

function bufferFor(v: HTMLVideoElement): CaptionBuffer {
  const src = `${v.currentSrc}|${location.href}`;
  let b = buffers.get(v);
  if (!b || b.src !== src) buffers.set(v, (b = { src, buffer: new CaptionBuffer() }));
  return b.buffer;
}

/** Remember caption lines as they appear. Started only after a key press or on a switched-on site. */
export function watch(): void {
  if (timer !== undefined) return;
  let ticks = 0, current: HTMLVideoElement | null = null;
  timer = window.setInterval(() => {
    if (!current || !current.isConnected || ticks++ % 10 === 0) current = mainVideo();
    if (current && !current.paused) bufferFor(current).add(current.currentTime, onScreenCaption(current));
  }, 500);
}

export function unwatch(): void {
  clearInterval(timer);
  timer = undefined;
}

function chooseTrack(v: HTMLVideoElement): TextTrack | null {
  const tracks = [...v.textTracks].filter((t) => t.kind === "captions" || t.kind === "subtitles");
  const lang = navigator.language.slice(0, 2);
  return (
    tracks.find((t) => t.mode === "showing") ??
    tracks.find((t) => t.language.startsWith(lang)) ??
    tracks.find((t) => t.language.startsWith("en")) ??
    tracks[0] ?? null
  );
}

export async function trackLines(v: HTMLVideoElement, second: number, waitMs = 1500): Promise<Line[]> {
  const track = chooseTrack(v);
  if (!track) return [];
  const before = track.mode;
  if (before === "disabled") track.mode = "hidden";
  try {
    for (let waited = 0; !track.cues?.length && waited < waitMs; waited += 100) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return [...(track.cues ?? [])]
      .filter((c) => c.endTime >= second - WINDOW_S && c.startTime <= second + WINDOW_S)
      .map((c) => ({ start: c.startTime, end: c.endTime, text: (c as VTTCue).text ?? "" }));
  } finally {
    if (before === "disabled") track.mode = before;
  }
}

function isBlack(source: CanvasImageSource): boolean {
  const c = document.createElement("canvas");
  c.width = 160; c.height = 90;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(source, 0, 0, 160, 90);
  const d = g.getImageData(0, 0, 160, 90).data;
  for (let i = 0; i < d.length; i += 4) if (d[i]! > 16 || d[i + 1]! > 16 || d[i + 2]! > 16) return false;
  return true;
}

export function grabFrame(v: HTMLVideoElement): Pick<VideoData, "picture" | "frameState"> {
  // A video using protected playback is never pictured, by canvas or by screenshot.
  if (v.mediaKeys) return { frameState: "protected" };
  if (!v.videoWidth) return { frameState: "none" };
  const scale = Math.min(1, MAX_WIDTH / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  try {
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    if (isBlack(c)) return { frameState: "black" };
    return { frameState: "ok", picture: c.toDataURL("image/jpeg", 0.8) };
  } catch {
    return { frameState: "tainted" };
  }
}

export async function collectVideo(): Promise<VideoData | null> {
  const v = mainVideo();
  if (!v) return null;
  // The moment and its picture are taken first, before anything that has to wait.
  const second = v.currentTime;
  const frame = grabFrame(v);
  const rect = visibleRect(v);
  const seen = bufferFor(v).all();
  const now = onScreenCaption(v);
  if (now) seen.push({ start: second, end: second, text: now });
  watch();
  const fromTrack = await trackLines(v, second);
  const panel = transcriptLines(second);
  // Prefer complete sources; on-screen scraps only fill in when there are none.
  const lines = fromTrack.length ? fromTrack : panel.length ? panel : seen;
  return {
    url: urlAtTime(location.href, second),
    second: Math.round(second * 10) / 10,
    duration: Number.isFinite(v.duration) ? Math.round(v.duration) : undefined,
    captions: joinCaptions(windowLines(lines, second)),
    rect,
    ...frame,
  };
}
