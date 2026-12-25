import { api } from "./api";
import { chooseVideo } from "./choose";
import { call, LabDown, LabRefused } from "./lab";
import type { Frame } from "./content/page";
import { Queue, QueueFull, type Item } from "./queue";
import { originPattern, siteIsOn, toggled } from "./sites";
import type { PageInfo, Probe, Rect, VideoData, WebData } from "./types";
import { clock, hostOf, looksLikePlayer, urlAtTime, youtubeId } from "./url";

// The token is kept here. Scripts that live inside web pages have no business reading it.
void (api.storage.local as any).setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })?.catch?.(() => {});

const queue = new Queue();
const SCRIPT_ID = "peira-sites";
const ALARM = "peira-drain";

// ---------- sites ----------

interface SiteState { sites: string[]; players: string[]; unsynced: boolean }

async function siteState(): Promise<SiteState> {
  const s = await api.storage.local.get(["sites", "players", "unsynced"]);
  return { sites: (s.sites as string[]) ?? [], players: (s.players as string[]) ?? [], unsynced: !!s.unsynced };
}

async function register(): Promise<void> {
  const { sites, players } = await siteState();
  const granted: string[] = [];
  const has = async (h: string) => api.permissions.contains({ origins: [originPattern(h)] });
  for (const h of sites) if (await has(h)) granted.push(originPattern(h));
  if (granted.length) for (const h of players) if (await has(h)) granted.push(originPattern(h));
  const existing = await api.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length) await api.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (granted.length) {
    await api.scripting.registerContentScripts([{
      id: SCRIPT_ID, js: ["content.js"], matches: [...new Set(granted)],
      allFrames: true, runAt: "document_idle", persistAcrossSessions: true,
    }]);
  }
}

let siteWork: Promise<unknown> = Promise.resolve();
const serially = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = siteWork.then(fn, fn);
  siteWork = next.catch(() => {});
  return next;
};

/** Sends the local list to the Lab, keeping the Lab's other entries. */
async function pushSites(changed?: { host: string; on: boolean }): Promise<void> {
  const { sites } = await siteState();
  try {
    const lab = await call<{ sites: string[] }>("GET", "/api/sites");
    const next = changed ? toggled(lab.sites, changed.host, changed.on) : sites;
    await call("PUT", "/api/sites", { sites: next });
    await api.storage.local.set({ sites: next, unsynced: false });
  } catch {
    await api.storage.local.set({ unsynced: true });
  }
}

async function pullSites(): Promise<void> {
  const state = await siteState();
  if (state.unsynced) return pushSites();
  const lab = await call<{ sites: string[] }>("GET", "/api/sites").catch(() => null);
  if (lab) await api.storage.local.set({ sites: lab.sites });
}

async function tellTabs(host: string, on: boolean): Promise<void> {
  for (const tab of await api.tabs.query({})) {
    // tab.url is only visible for sites we hold permission for, which is all that matters here.
    if (hostOf(tab.url) !== host || tab.id === undefined) continue;
    if (on) await api.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["content.js"] }).catch(() => {});
    await api.tabs.sendMessage(tab.id, { type: "site-changed", on }).catch(() => {});
  }
}

function setSite(host: string, on: boolean): Promise<void> {
  return serially(async () => {
    const { sites } = await siteState();
    await api.storage.local.set({ sites: toggled(sites, host, on) });
    if (!on) await tellTabs(host, false);
    await register();
    await pushSites({ host, on });
    if (on) await tellTabs(host, true);
    else await api.permissions.remove({ origins: [originPattern(host)] }).catch(() => {});
  });
}

/** The permission prompt can close the popup, so the worker finishes the job. */
async function finishPending(): Promise<void> {
  const { pending } = await api.storage.local.get("pending");
  const p = pending as { host: string; players: string[]; record: boolean } | undefined;
  if (!p) return;
  const wanted = [...(p.record ? [p.host] : []), ...p.players].map(originPattern);
  if (!(await api.permissions.contains({ origins: wanted }))) return;
  await api.storage.local.remove("pending");
  const { players } = await siteState();
  await api.storage.local.set({ players: [...new Set([...players, ...p.players])] });
  if (p.record) await setSite(p.host, true);
  else await serially(register);
}

// ---------- sending and the waiting list ----------

interface LastItem { id?: string; queueId?: number; title: string; kind: "web" | "video"; second?: number; ts: number; caption?: string }

let draining: Promise<void> | null = null;

async function sendItem(item: Item): Promise<void> {
  const event = await call<{ id?: string }>("POST", item.path, item.body);
  await queue.remove(item.id!);
  // The caption may have been typed while this was on its way, so read it again.
  const { last } = await api.storage.local.get("last");
  const l = last as LastItem | undefined;
  if (l?.queueId === item.id) {
    await api.storage.local.set({ last: { ...l, id: event.id, queueId: undefined } });
  }
  const caption = (l?.queueId === item.id ? l?.caption : undefined) ?? item.caption;
  if (caption && event.id) await call("PATCH", `/api/events/${event.id}`, { caption }).catch(() => {});
}

function drain(): Promise<void> {
  return (draining ??= (async () => {
    const done = new Set<number>();
    for (;;) {
      const item = (await queue.all()).find((i) => !i.refused && !done.has(i.id!));
      if (!item) break;
      done.add(item.id!);
      try {
        await sendItem(item);
      } catch (e) {
        if (e instanceof LabRefused && e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status)) {
          await queue.put({ ...item, refused: e.message });
          continue;
        }
        // One item the Lab chokes on must not hold up the rest; anything else affects them all.
        if (e instanceof LabRefused && e.status >= 500) continue;
        break;
      }
    }
  })().finally(async () => {
    draining = null;
    const waiting = (await queue.all()).some((i) => !i.refused);
    if (!waiting) await api.alarms.clear(ALARM);
    else if (!(await api.alarms.get(ALARM))) await api.alarms.create(ALARM, { periodInMinutes: 1 });
  }));
}

type Outcome = "sent" | "waiting" | "unpaired" | "refused" | "full";

/** Everything goes through the waiting list first, so a sleeping worker cannot lose it. */
async function deliver(path: Item["path"], body: Record<string, unknown>, last?: Omit<LastItem, "queueId" | "ts">): Promise<Outcome> {
  let queueId: number;
  try {
    queueId = await queue.add(path, body);
  } catch (e) {
    if (!(e instanceof QueueFull)) throw e;
    await api.storage.local.set({ full: Date.now() });
    return "full";
  }
  if (last) await api.storage.local.set({ last: { ...last, queueId, ts: Date.now() } satisfies LastItem });
  await drain();
  // A drain already running may have looked at the list before this item was in it.
  if ((await queue.all()).some((i) => i.id === queueId)) await drain();
  const mine = (await queue.all()).find((i) => i.id === queueId);
  if (!mine) {
    await api.storage.local.remove("full");
    return "sent";
  }
  const { token } = await api.storage.local.get("token");
  if (mine.refused) return "refused";
  if (!token) return "unpaired";
  try {
    await call("GET", "/api/state");
  } catch (e) {
    if (e instanceof LabRefused && (e.status === 401 || e.status === 403)) return "unpaired";
  }
  return "waiting";
}

function message(outcome: Outcome, ok: string): string {
  if (outcome === "sent") return ok;
  if (outcome === "waiting") return "The Lab isn't running, saved here and will be sent later";
  if (outcome === "unpaired") return "Saved here. Pair with the Lab to send it";
  if (outcome === "refused") return "The Lab wouldn't take this one. Saved here; open Peira to see why";
  return "Not saved: the waiting list is full. Start the Lab to empty it";
}

// ---------- keeping a moment ----------

async function inFrame<T>(tabId: number, frameId: number, fn: string, arg?: unknown): Promise<T | null> {
  const [r] = await api.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: (name: string, a: unknown) => (globalThis as any).__peira?.[name](a) ?? null,
    args: [fn, arg ?? null],
  }).catch(() => []);
  return (r?.result as T) ?? null;
}

async function inject(tabId: number): Promise<boolean> {
  try {
    await api.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
    return true;
  } catch {
    // One frame we may not touch can fail the whole call in some browsers.
    return api.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).then(() => true, () => false);
  }
}

async function probes(tabId: number): Promise<Array<Probe & { frameId: number }>> {
  const run = (target: chrome.scripting.InjectionTarget) =>
    api.scripting.executeScript({ target, func: () => (globalThis as any).__peira?.probe() ?? null });
  const results = await run({ tabId, allFrames: true }).catch(() => run({ tabId }).catch(() => []));
  return results.filter((r) => r.result).map((r) => ({ ...(r.result as Probe), frameId: r.frameId ?? 0 }));
}

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(s)}`;
}

/** A screenshot of the visible tab, cut to the video. "black" means the page does not allow a picture. */
async function screenshotCrop(tab: chrome.tabs.Tab, rect: Rect, viewportWidth: number): Promise<string | "black" | null> {
  if (!tab.active || rect.width < 80 || rect.height < 45) return null;
  try {
    const shot = await api.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    const full = await createImageBitmap(await (await fetch(shot)).blob());
    const k = full.width / viewportWidth;
    const sx = Math.round(rect.x * k), sy = Math.round(rect.y * k);
    const sw = Math.min(full.width - sx, Math.round(rect.width * k)), sh = Math.min(full.height - sy, Math.round(rect.height * k));
    if (sw <= 0 || sh <= 0) return null;
    const scale = Math.min(1, 1280 / sw);
    const canvas = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale));
    const g = canvas.getContext("2d")!;
    g.drawImage(full, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    // Judge the middle only: a player's own control bar shows even when the picture itself is withheld.
    const w = canvas.width, h = canvas.height;
    const d = g.getImageData(w * 0.05, h * 0.05, Math.max(1, w * 0.9), Math.max(1, h * 0.7)).data;
    let black = true;
    for (let i = 0; i < d.length && black; i += 4) if (d[i]! > 16 || d[i + 1]! > 16 || d[i + 2]! > 16) black = false;
    if (black) return "black";
    return toDataUrl(await canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 }));
  } catch {
    return null;
  }
}

/** Where a child frame sits in the top page. Only direct children can be placed. */
function frameRect(frames: Frame[], url: string, inner: Rect): Rect | null {
  const same = (f: Frame) => f.src === url || (youtubeId(f.src) !== null && youtubeId(f.src) === youtubeId(url));
  const origin = (u: string) => { try { return new URL(u).origin; } catch { return ""; } };
  const byOrigin = frames.filter((f) => origin(f.src) === origin(url));
  const f = frames.find(same) ?? (byOrigin.length === 1 ? byOrigin[0] : undefined);
  if (!f) return null;
  return {
    x: f.rect.x + inner.x, y: f.rect.y + inner.y,
    width: Math.min(inner.width, f.rect.width - inner.x), height: Math.min(inner.height, f.rect.height - inner.y),
  };
}

async function flash(tabId: number, ok: boolean): Promise<void> {
  await api.action.setBadgeBackgroundColor({ color: "#a4551c", tabId }).catch(() => {});
  await api.action.setBadgeText({ text: ok ? "✓" : "!", tabId }).catch(() => {});
  setTimeout(() => void api.action.setBadgeText({ text: "", tabId }).catch(() => {}), 2500);
}

async function keepTab(tab: chrome.tabs.Tab): Promise<string> {
  const tabId = tab.id!;
  const injected = await inject(tabId);
  if (!injected) {
    // Browser pages, PDF viewers and the like: keep at least where it was.
    if (!tab.url || !/^(https?|file):/.test(tab.url)) {
      await flash(tabId, false);
      return "This page can't be kept";
    }
    const title = tab.title ?? tab.url;
    const out = await deliver("/api/keep/web", { url: tab.url, title, text: "", scroll: 0 }, { title, kind: "web" });
    await flash(tabId, out !== "full");
    return message(out, "Kept the link");
  }

  await inFrame(tabId, 0, "hideToast");
  const best = chooseVideo(await probes(tabId));
  const video = best ? await inFrame<VideoData>(tabId, best.frameId, "collectVideo") : null;
  const page = await inFrame<PageInfo>(tabId, 0, "pageInfo");
  const frames = (await inFrame<Frame[]>(tabId, 0, "playerFrames")) ?? [];
  let text: string;

  if (video && page) {
    let { picture, rect } = video;
    let blocked = video.frameState === "protected";
    if (!picture && (video.frameState === "tainted" || video.frameState === "black")) {
      const placed = best!.frameId === 0 ? rect : frameRect(frames, best!.url, rect);
      const shot = placed ? await screenshotCrop(tab, placed, page.viewportWidth) : null;
      if (shot === "black") blocked = true;
      else if (shot) picture = shot;
    }
    // An embedded YouTube player gives the better link; any other player frame keeps the course page's.
    const url = youtubeId(video.url) ? video.url : urlAtTime(best!.frameId === 0 ? video.url : page.url, video.second);
    const body = {
      url, title: page.title || url, course: page.course, second: video.second,
      duration: video.duration, captions: video.captions, picture, blocked,
    };
    const out = await deliver("/api/keep/video", body, { title: body.title, kind: "video", second: video.second });
    text = message(out, `Kept, ${clock(video.second)}`);
  } else {
    const web = await inFrame<WebData>(tabId, 0, "collectWeb");
    const data: WebData = web ?? { url: tab.url ?? "", title: tab.title ?? "", text: "", scroll: 0 };
    // A player we were not allowed into: keep the page, with a picture of the player if possible.
    const player = frames[0];
    const shot = player && page ? await screenshotCrop(tab, player.rect, page.viewportWidth) : null;
    const body = { ...data, picture: shot && shot !== "black" ? shot : undefined };
    const out = await deliver("/api/keep/web", body, { title: data.title || data.url, kind: "web" });
    const unreachable = player && !(await api.permissions.contains({ origins: [originPattern(hostOf(player.src)!)] }));
    text = message(out, unreachable && looksLikePlayer(player.src) ? "Kept the page. Open Peira to reach the video player" : "Kept");
  }
  await inFrame(tabId, 0, "toast", text);
  return text;
}

let keeping: Promise<string> | null = null;

async function keep(tab?: chrome.tabs.Tab): Promise<string> {
  const t = tab ?? (await api.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (t?.id === undefined) return "No page to keep";
  // A held or doubled key press is one moment, not two.
  return (keeping ??= keepTab(t).finally(() => { keeping = null; }));
}

// ---------- events ----------

async function handle(msg: any, sender: chrome.runtime.MessageSender): Promise<unknown> {
  // From a content script: the top page decides whether anything may be recorded.
  if (msg.type === "site") return { on: siteIsOn(sender.tab?.url, (await siteState()).sites) };
  if (msg.type === "read") {
    if (sender.frameId !== 0 || !siteIsOn(sender.tab?.url, (await siteState()).sites)) return { ok: false };
    const b = msg.body;
    const outcome = await deliver("/api/read/web", { url: b.url, title: b.title, text: b.text, scroll: b.scroll, seconds: b.seconds });
    return { ok: outcome !== "full" };
  }
  // The rest is for the popup only.
  if (sender.url === undefined || !sender.url.startsWith(api.runtime.getURL(""))) return null;
  if (msg.type === "keep") return { text: await keep(msg.tabId === undefined ? undefined : await api.tabs.get(msg.tabId)) };
  if (msg.type === "set-site") return setSite(msg.host, msg.on).then(() => ({ ok: true }));
  if (msg.type === "pending") return finishPending().then(() => ({ ok: true }));
  if (msg.type === "status") {
    let connection: "connected" | "down" | "unpaired" = "unpaired";
    if ((await api.storage.local.get("token")).token) {
      try {
        await call("GET", "/api/state");
        connection = "connected";
        await serially(async () => { await pullSites(); await register(); });
        await drain();
      } catch (e) {
        connection = e instanceof LabDown ? "down" : "unpaired";
      }
    }
    const items = await queue.all();
    const { last, full } = await api.storage.local.get(["last", "full"]);
    return {
      connection, last, full: !!full,
      waiting: items.filter((i) => !i.refused).length,
      refused: items.filter((i) => i.refused).map((i) => i.refused),
    };
  }
  if (msg.type === "pair") {
    const r = await call<{ token: string }>("POST", "/api/pair/extension/claim", { code: msg.code }, false);
    await api.storage.local.set({ token: r.token });
    await serially(async () => { await pullSites(); await register(); });
    await drain();
    return { ok: true };
  }
  if (msg.type === "caption") {
    const { last } = await api.storage.local.get("last");
    const l = last as LastItem | undefined;
    if (!l) return { ok: false };
    await api.storage.local.set({ last: { ...l, caption: msg.caption } });
    if (l.id) await call("PATCH", `/api/events/${l.id}`, { caption: msg.caption });
    else if (l.queueId !== undefined) {
      const item = (await queue.all()).find((i) => i.id === l.queueId);
      if (item) await queue.put({ ...item, caption: msg.caption });
    }
    return { ok: true };
  }
  if (msg.type === "refused") {
    for (const i of await queue.all()) {
      if (!i.refused) continue;
      if (msg.action === "discard") await queue.remove(i.id!);
      else await queue.put({ ...i, refused: undefined });
    }
    await drain();
    return { ok: true };
  }
  return null;
}

api.runtime.onMessage.addListener((msg, sender, reply) => {
  handle(msg, sender).then(reply, (e) => reply({ error: e?.message ?? "Something went wrong" }));
  return true;
});
api.commands.onCommand.addListener((command, tab) => { if (command === "keep") void keep(tab); });
api.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) void drain(); });
api.permissions.onAdded.addListener(() => void finishPending());
api.permissions.onRemoved.addListener(() => void serially(register));
api.runtime.onStartup.addListener(() => { void serially(register); void drain(); });
api.runtime.onInstalled.addListener(() => { void serially(register); void drain(); });

// The headless tests cannot press extension shortcuts, so the test build calls the same function.
if (__TEST__) Object.assign(globalThis, { peiraKeep: keep, peiraQueue: () => queue.all() });
