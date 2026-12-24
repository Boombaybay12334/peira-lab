import { api } from "../api";
import { LAB } from "../lab";
import { originPattern, siteIsOn } from "../sites";
import { clock, hostOf, looksLikePlayer } from "../url";
import type { Frame } from "../content/page";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const send = (msg: object): Promise<any> => api.runtime.sendMessage(msg);
const note = (text: string) => { $("note").textContent = text; };

let tab: chrome.tabs.Tab | undefined;
let host: string | null = null;
let playerHost: string | null = null;

const STATE = { connected: "Connected to the Lab", down: "The Lab isn't running", unpaired: "Not paired with the Lab" };

async function refresh(): Promise<void> {
  const s = await send({ type: "status" });
  $("state").textContent = STATE[s.connection as keyof typeof STATE];
  $("pair").hidden = s.connection !== "unpaired";
  const bits: string[] = [];
  if (s.waiting) bits.push(`${s.waiting} waiting to be sent.`);
  if (s.full) bits.push("The waiting list filled up, so something was not saved.");
  if (bits.length) note(bits.join(" "));
  $("refused").hidden = !s.refused.length;
  $("refused-text").textContent = s.refused.length ? `The Lab refused ${s.refused.length} of the waiting items: ${s.refused[0]}` : "";
  $("last").hidden = !s.last;
  if (s.last) {
    const a = $<HTMLAnchorElement>("last-title");
    a.textContent = s.last.title + (s.last.second !== undefined ? `, ${clock(s.last.second)}` : "");
    a.href = `${LAB}/`;
    const input = $<HTMLInputElement>("caption");
    if (document.activeElement !== input) input.value = s.last.caption ?? "";
  }
}

async function siteControls(): Promise<void> {
  host = hostOf(tab?.url);
  if (!host) return;
  const { sites = [] } = await api.storage.local.get("sites");
  const granted = await api.permissions.contains({ origins: [originPattern(host)] });
  $("site-row").hidden = false;
  $<HTMLInputElement>("site").checked = granted && siteIsOn(tab!.url, sites as string[]);
  $("site-label").textContent = `Remember what I read on ${host}`;

  // Is there a video player from another site that we may not look into?
  const [r] = await api.scripting.executeScript({ target: { tabId: tab!.id! }, files: ["content.js"] })
    .then(() => api.scripting.executeScript({ target: { tabId: tab!.id! }, func: () => (globalThis as any).__peira.playerFrames() }))
    .catch(() => []);
  for (const f of ((r?.result as Frame[]) ?? [])) {
    const h = hostOf(f.src);
    if (!h || h === host || !looksLikePlayer(f.src)) continue;
    if (await api.permissions.contains({ origins: [originPattern(h)] })) continue;
    playerHost = h;
    $("player").textContent = `Reach the video player from ${h}`;
    $("player-row").hidden = false;
    break;
  }
}

/** permissions.request must be the first thing that happens after the click. */
function request(hosts: string[], record: boolean): Promise<boolean> {
  void api.storage.local.set({ pending: { host, players: record ? [] : hosts, record } });
  return api.permissions.request({ origins: hosts.map(originPattern) }).then(async (ok) => {
    if (ok) await send({ type: "pending" });
    else await api.storage.local.remove("pending");
    return ok;
  });
}

async function start(): Promise<void> {
  const forced = __TEST__ ? Number(new URLSearchParams(location.search).get("tab")) : 0;
  tab = forced ? await api.tabs.get(forced) : (await api.tabs.query({ active: true, currentWindow: true }))[0];

  const command = (await api.commands.getAll()).find((c) => c.name === "keep");
  const where = navigator.userAgent.includes("Firefox") ? "about:addons, under Manage extension shortcuts" : "chrome://extensions/shortcuts";
  $("shortcut").textContent = command?.shortcut
    ? `Or press ${command.shortcut}. Change it at ${where}.`
    : `No key is set. Choose one at ${where}.`;

  // Firefox may leave the Lab's address for the person to allow.
  const lab = { origins: [`${new URL(LAB).protocol}//${new URL(LAB).hostname}/*`] };
  $("allow").hidden = await api.permissions.contains(lab);
  $("allow").onclick = () => void api.permissions.request(lab).then(() => location.reload());

  $("keep").onclick = async () => {
    note("Keeping…");
    const r = await send({ type: "keep", tabId: tab?.id });
    note(r.text ?? r.error);
    await refresh();
  };
  $<HTMLInputElement>("site").onchange = async (e) => {
    const box = e.target as HTMLInputElement;
    if (box.checked) box.checked = await request([host!], true);
    else await send({ type: "set-site", host, on: false });
  };
  $("player").onclick = () => void request([playerHost!], false).then((ok) => {
    if (ok) { $("player-row").hidden = true; note("Done. Press your key on the video."); }
  });
  $("pair").onsubmit = async (e) => {
    e.preventDefault();
    const r = await send({ type: "pair", code: $<HTMLInputElement>("code").value.trim() });
    note(r.error ?? "Paired.");
    await refresh();
  };
  const caption = $<HTMLInputElement>("caption");
  const save = async () => {
    const r = await send({ type: "caption", caption: caption.value.trim() });
    note(r.error ?? "Line saved.");
  };
  $("caption-form").onsubmit = (e) => { e.preventDefault(); void save(); };
  $("retry").onclick = () => void send({ type: "refused", action: "retry" }).then(refresh);
  $("discard").onclick = () => void send({ type: "refused", action: "discard" }).then(refresh);

  await siteControls();
  await refresh();
  const theme = await (async () => {
    const { token } = await api.storage.local.get("token");
    if (!token) return null;
    return fetch(`${LAB}/api/settings`, { headers: { "X-Peira-Token": token as string } })
      .then((r) => r.json()).then((s) => s.theme).catch(() => null);
  })();
  if (theme) document.documentElement.dataset.theme = theme;
}

void start();
