/** Where each course site shows its caption lines. Only what is on the screen is read. */
import { type Line, stampSeconds } from "../captions";
import { youtubeId } from "../url";

export function deepAll<T extends Element = Element>(selector: string, root: Document | ShadowRoot = document, depth = 0): T[] {
  const found = [...root.querySelectorAll<T>(selector)];
  if (depth < 4) {
    const all = root.querySelectorAll("*");
    for (let i = 0; i < all.length && i < 8000; i++) {
      const s = all[i]!.shadowRoot;
      if (s) found.push(...deepAll<T>(selector, s, depth + 1));
    }
  }
  return found;
}

const ON_SCREEN: Array<[RegExp, string]> = [
  [/(^|\.)youtube(-nocookie)?\.com$/, ".ytp-caption-window-container .ytp-caption-segment"],
  [/(^|\.)coursera\.org$/, ".vjs-text-track-display .vjs-text-track-cue, .rc-VideoSubtitle"],
  [/(^|\.)udemy\.com$/, "[data-purpose='captions-cue-text']"],
  [/(^|\.)khanacademy\.org$/, ".ytp-caption-segment"],
  [/(^|\.)(nptel\.ac\.in|swayam\.gov\.in|swayam2\.ac\.in)$/, ".ytp-caption-segment, .vjs-text-track-cue"],
];

function shown(el: Element): boolean {
  const r = el.getBoundingClientRect();
  const s = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0";
}

// This runs twice a second while a video plays, so it looks only in the video's own tree.
const rootOf = (video: Element) => video.getRootNode() as Document | ShadowRoot;

/** Visible elements that look like captions and sit on or just under the video. */
export function genericCaptionElements(video: Element): Element[] {
  const v = video.getBoundingClientRect();
  return [...rootOf(video).querySelectorAll("[class*='caption' i], [class*='subtitle' i], [class*='cue' i]")].filter((el) => {
    if (el.closest("input, textarea, [contenteditable], button, [role=menu], [class*='menu' i]")) return false;
    const text = el.textContent?.trim() ?? "";
    if (!text || text.length > 250 || el.querySelector("video, input, button")) return false;
    if (!shown(el)) return false;
    const r = el.getBoundingClientRect();
    return r.right > v.left && r.left < v.right && r.top >= v.top && r.top <= v.bottom + 120;
  });
}

export function onScreenCaption(video: Element): string {
  const selector = ON_SCREEN.find(([re]) => re.test(location.hostname))?.[1];
  let els = selector ? [...rootOf(video).querySelectorAll(selector)].filter(shown) : [];
  if (!els.length) els = genericCaptionElements(video);
  // Keep the innermost matches only, so a line isn't read twice.
  const leaves = els.filter((e) => !els.some((o) => o !== e && e.contains(o)));
  return leaves.map((e) => e.textContent?.trim() ?? "").filter(Boolean).join(" ");
}

/** Lines from a transcript panel the person has open. */
export function transcriptLines(second: number): Line[] {
  const host = location.hostname;
  const lines: Line[] = [];
  if (/(^|\.)youtube\.com$/.test(host)) {
    for (const seg of deepAll("ytd-transcript-segment-renderer, transcript-segment-view-model")) {
      const stamp = seg.querySelector(".segment-timestamp, [class*='Timestamp' i]")?.textContent ?? "";
      const text = seg.querySelector(".segment-text, [role=text], span[class*='String' i]")?.textContent ?? "";
      const at = stampSeconds(stamp);
      if (at !== null && text) lines.push({ start: at, end: at, text });
    }
  } else if (/(^|\.)udemy\.com$/.test(host)) {
    // No times here: the highlighted line and its neighbours stand for "now".
    const cues = deepAll("[data-purpose='transcript-cue'], [data-purpose='transcript-cue-active']");
    const now = cues.findIndex((c) => c.getAttribute("data-purpose") === "transcript-cue-active");
    if (now >= 0) {
      cues.slice(Math.max(0, now - 8), now + 9).forEach((c, i) => {
        lines.push({ start: second + i / 100, end: second + i / 100, text: c.textContent ?? "" });
      });
    }
  } else {
    for (const el of deepAll("[class*='transcript' i] [data-start], [class*='transcript' i] [data-time]")) {
      const at = Number(el.getAttribute("data-start") ?? el.getAttribute("data-time"));
      if (Number.isFinite(at)) lines.push({ start: at, end: at, text: el.textContent ?? "" });
    }
  }
  return lines;
}

const title = (slug: string) => slug.replace(/[-_]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function courseName(url: string = location.href): string | undefined {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, "");
  const first = (sel: string) => document.querySelector(sel)?.textContent?.trim() || undefined;
  if (host.endsWith("coursera.org")) {
    const slug = /\/learn\/([^/]+)/.exec(u.pathname)?.[1];
    return slug && title(slug);
  }
  if (host.endsWith("udemy.com")) {
    const slug = /\/course\/([^/]+)/.exec(u.pathname)?.[1];
    return first("[data-purpose='course-header-title']") ?? (slug && title(slug));
  }
  if (host.endsWith("khanacademy.org")) {
    const parts = u.pathname.split("/").filter(Boolean).slice(0, 2);
    return parts.length === 2 ? title(parts[1]!) : undefined;
  }
  if (/(nptel\.ac\.in|swayam\.gov\.in|swayam2\.ac\.in)$/.test(host)) {
    return first(".course-title, .gcb-product-headers-large h1, h1") ?? document.title.split(" - ")[0];
  }
  if (youtubeId(url) && u.searchParams.has("list")) {
    return first("ytd-playlist-panel-renderer h3 a, ytd-playlist-panel-renderer .title");
  }
  return undefined;
}
