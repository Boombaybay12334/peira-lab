import { readableText, selectionText } from "../extract";
import type { PageInfo, Rect, WebData } from "../types";
import { cleanUrl, youtubeId } from "../url";
import { courseName } from "./adapters";

/** How far down the page, from 0 (top) to 1 (end). */
export function scrollFraction(): number {
  const room = document.documentElement.scrollHeight - innerHeight;
  return room > 0 ? Math.min(1, Math.max(0, Math.round((scrollY / room) * 1000) / 1000)) : 0;
}

export function pageInfo(): PageInfo {
  return {
    url: cleanUrl(location.href),
    title: document.title,
    course: courseName(),
    viewportWidth: innerWidth,
    viewportHeight: innerHeight,
  };
}

export function collectWeb(): WebData {
  return {
    url: cleanUrl(location.href),
    title: document.title,
    text: readableText(document),
    selection: selectionText(document) || undefined,
    scroll: scrollFraction(),
  };
}

export interface Frame { src: string; rect: Rect }

/** Large embedded frames, which may hold a video player on another site. */
export function playerFrames(): Frame[] {
  const out: Frame[] = [];
  for (const f of document.querySelectorAll("iframe")) {
    const r = f.getBoundingClientRect();
    const x = Math.max(0, r.left), y = Math.max(0, r.top);
    const width = Math.min(innerWidth, r.right) - x, height = Math.min(innerHeight, r.bottom) - y;
    if (width < 200 || height < 110 || !/^https?:/.test(f.src)) continue;
    const player =
      youtubeId(f.src) !== null || /player|video|embed|vimeo|kaltura|wistia|jwp|brightcove|panopto/i.test(f.src) ||
      /autoplay|encrypted-media/.test(f.allow) || f.allowFullscreen;
    if (player) out.push({ src: f.src, rect: { x, y, width, height } });
  }
  return out.sort((a, b) => b.rect.width * b.rect.height - a.rect.width * a.rect.height);
}
