/** The reading record. It runs only in the top page of a site that was switched on. */
import { api } from "../api";
import { readableText, sensitivePage } from "../extract";
import { cleanUrl } from "../url";
import { scrollFraction } from "./page";

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};

let timer: number | undefined;
let listeners: AbortController | null = null;

export function startReading(): void {
  if (timer !== undefined) return;
  let url = location.href, shownMs = 0, sentMs = 0, sentFirst = false, last = Date.now();
  let snap: { title: string; text: string; scroll: number } | null = null;
  let spoiled = false;

  const look = () => {
    // Once a password or card box has shown, this page is left out altogether.
    if (spoiled || sensitivePage(document, visible)) { spoiled = true; snap = null; return; }
    if (location.href === url) snap = { title: document.title, text: readableText(document), scroll: scrollFraction() };
  };
  const send = () => {
    const seconds = Math.round((shownMs - sentMs) / 1000);
    if (spoiled || !snap?.text || seconds < 1) return;
    sentMs = shownMs;
    sentFirst = true;
    void api.runtime.sendMessage({ type: "read", body: { url: cleanUrl(url), ...snap, seconds } }).catch(() => {});
  };
  const count = () => {
    const now = Date.now();
    // A long gap means the laptop slept; that time was not spent reading.
    if (document.visibilityState === "visible") shownMs += Math.min(now - last, 2000);
    last = now;
  };
  const leave = () => {
    count();
    if (sensitivePage(document, visible)) spoiled = true;
    // Under five seconds is passing through, not reading.
    if (shownMs - sentMs >= Math.min(5000, __READ_MS__)) { if (location.href === url) look(); send(); }
  };
  const reset = () => { url = location.href; shownMs = sentMs = 0; sentFirst = false; snap = null; spoiled = false; };

  timer = window.setInterval(() => {
    count();
    if (location.href !== url) { if (shownMs - sentMs >= Math.min(5000, __READ_MS__)) send(); reset(); return; }
    if (!sentFirst && shownMs >= __READ_MS__) { look(); send(); }
    // One early copy of the text, in case the site swaps the page out without loading a new one.
    else if (!snap && !spoiled && shownMs >= 2000) look();
  }, 1000);

  listeners = new AbortController();
  const opts = { signal: listeners.signal };
  addEventListener("pagehide", leave, opts);
  addEventListener("pageshow", (e) => { if ((e as PageTransitionEvent).persisted) { reset(); last = Date.now(); } }, opts);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); else last = Date.now(); }, opts);
}

export function stopReading(): void {
  clearInterval(timer);
  timer = undefined;
  listeners?.abort();
}
