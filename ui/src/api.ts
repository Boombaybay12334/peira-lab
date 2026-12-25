// One typed function for every endpoint in docs/CONTRACT.md.
import type {
  AddResult, Ask, Bench, BenchInfo, Canvas, Doc, Environment, InstrumentInfo, LabEvent, LabState,
  Placement, ReviewItem, SearchAnswer, Settings, Trail, TrailDetail, TrailKind, TrayItem, Version,
} from "./types";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
  /** The engine could not be reached at all. */
  get offline(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

type Listener = (online: boolean) => void;
const listeners = new Set<Listener>();
export function onReachability(fn: Listener): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
const report = (online: boolean) => listeners.forEach((fn) => fn(online));

async function request<T>(method: string, path: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: "same-origin", ...init });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    report(false);
    throw new ApiError("The Lab isn't running. Start it with: peira start", 0);
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = ((await res.json()) as { detail?: string }).detail ?? "";
    } catch { /* not JSON */ }
    // A proxy with nothing behind it answers 500 with an empty body.
    const status = res.status === 500 && !detail ? 502 : res.status;
    const err = new ApiError(
      detail || (status === 401 || status === 403
        ? "This window isn't signed in to the Lab. Open it again with: peira open"
        : `The Lab could not do that (${res.status}). Try again.`),
      status,
    );
    report(!err.offline);
    throw err;
  }
  report(true);
  const text = await res.text();
  if (!text) return undefined as T;
  return (res.headers.get("content-type") ?? "").includes("json") ? (JSON.parse(text) as T) : (text as T);
}

const get = <T>(p: string, init?: RequestInit) => request<T>("GET", p, undefined, init);
const post = <T>(p: string, b: unknown = {}, init?: RequestInit) => request<T>("POST", p, b, init);
const put = <T>(p: string, b: unknown, init?: RequestInit) => request<T>("PUT", p, b, init);
const patch = <T>(p: string, b: unknown) => request<T>("PATCH", p, b);
const del = <T>(p: string, init?: RequestInit) => request<T>("DELETE", p, undefined, init);
const e = encodeURIComponent;

export function query(params: Record<string, string | number | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

function form(fields: Record<string, string | Blob | undefined>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.append(k, v);
  return f;
}

export const api = {
  state: () => get<LabState>("/api/state"),

  trails: () => get<Trail[]>("/api/trails"),
  createTrail: (title: string, kind: TrailKind) => post<Trail>("/api/trails", { title, kind }),
  updateTrail: (slug: string, change: { title?: string; kind?: TrailKind; ground?: number }) => patch<Trail>(`/api/trails/${e(slug)}`, change),
  deleteTrail: (slug: string, keepalive = false) => del<void>(`/api/trails/${e(slug)}`, { keepalive }),
  recent: (limit = 10) => get<(LabEvent & { trail_title: string })[]>(`/api/recent${query({ limit })}`),
  findInBook: (id: string, q: string) => get<{ pages: { page: number; snippet_html: string }[] }>(`/api/library/${e(id)}/find${query({ q })}`),
  trail: (slug: string) => get<TrailDetail>(`/api/trails/${e(slug)}`),
  exportTrail: (slug: string) => post<{ path: string; markdown: string }>(`/api/trails/${e(slug)}/export`),
  uploadCaptions: (slug: string, file: File, source?: string) =>
    post<{ cues: number; matched_events: number }>(`/api/trails/${e(slug)}/captions`, form({ file, source })),

  updateEvent: (id: string, change: { caption?: string; trail?: string }, keepalive = false) =>
    request<LabEvent>("PATCH", `/api/events/${e(id)}`, change, { keepalive }),
  deleteEvent: (id: string, keepalive = false) => del<void>(`/api/events/${e(id)}`, { keepalive }),
  addEventFile: (id: string, file: File) => post<LabEvent>(`/api/events/${e(id)}/files`, form({ file })),
  note: (trail: string, text: string) => post<LabEvent>("/api/notes", { trail, text }),
  /** A kept picture or added file, from the stored path ("captures/2026-12/e_x.jpg"). */
  captureUrl: (path: string) => `/api/captures/${path.replace(/^captures\//, "").split("/").map(e).join("/")}`,

  tray: () => get<TrayItem[]>("/api/tray"),
  placeTray: (id: string, where: Placement) => post<LabEvent>(`/api/tray/${e(id)}/place`, where),
  deleteTray: (id: string, keepalive = false) => del<void>(`/api/tray/${e(id)}`, { keepalive }),

  library: () => get<Doc[]>("/api/library"),
  addPath: (path: string) => post<AddResult>("/api/library", { path }),
  addFile: (file: File) => post<AddResult>("/api/library", form({ file })),
  renameDoc: (id: string, title: string) => patch<Doc>(`/api/library/${e(id)}`, { title }),
  forgetDoc: (id: string, keepalive = false) => del<void>(`/api/library/${e(id)}`, { keepalive }),
  docFileUrl: (id: string) => `/api/library/${e(id)}/file`,
  pageImageUrl: (id: string, page: number, w = 900) => `/api/library/${e(id)}/page/${page}.png?w=${w}`,
  pageText: (id: string, page: number) => get<{ text: string }>(`/api/library/${e(id)}/page/${page}/text`),

  read: (doc: string, page: number, seconds: number, keepalive = false) =>
    post<unknown>("/api/read", { doc, page, seconds }, { keepalive }),
  keepPage: (doc: string, page: number, selection?: string, caption?: string) =>
    post<LabEvent>("/api/keep/page", { doc, page, selection, caption }),
  keepWeb: (b: { url: string; title: string; text: string; selection?: string; scroll: number; picture?: string }) =>
    post<LabEvent>("/api/keep/web", b),
  keepVideo: (b: { url: string; title: string; course?: string; second: number; duration?: number; captions?: string; picture?: string; blocked: boolean }) =>
    post<LabEvent>("/api/keep/video", b),
  readWeb: (b: { url: string; title: string; text: string; scroll: number; seconds: number }) => post<unknown>("/api/read/web", b),
  sites: () => get<{ sites: string[] }>("/api/sites"),
  setSites: (sites: string[]) => put<{ sites: string[] }>("/api/sites", { sites }),

  search: (q: string, opts: { trail?: string; since?: string; limit?: number } = {}, signal?: AbortSignal) =>
    get<SearchAnswer>(`/api/search${query({ q, ...opts })}`, { signal }),
  review: () => get<ReviewItem[]>("/api/review"),
  answerReview: (id: string, answer: "yes" | "not_yet" | "later") => post<unknown>(`/api/review/${e(id)}`, { answer }),

  asks: () => get<Ask[]>("/api/asks"),
  answerAsk: (id: string, allow: boolean) => post<unknown>(`/api/asks/${e(id)}`, { allow }),

  benches: () => get<BenchInfo[]>("/api/benches"),
  createBench: (title: string) => post<BenchInfo>("/api/benches", { title }),
  bench: (slug: string) => get<Bench>(`/api/benches/${e(slug)}`),
  saveBench: (slug: string, body: { title?: string; canvas: Canvas; cells: Record<string, string> }, keepalive = false) =>
    put<unknown>(`/api/benches/${e(slug)}`, body, { keepalive }),
  versions: (slug: string) => get<Version[]>(`/api/benches/${e(slug)}/versions`),
  restoreVersion: (slug: string, id: string) => post<unknown>(`/api/benches/${e(slug)}/versions/${e(id)}/restore`),
  run: (slug: string, cell: string, source: string, beside?: { doc: string; page: number }) =>
    post<{ run: string }>(`/api/benches/${e(slug)}/run`, { cell, source, beside }),
  interrupt: (slug: string) => post<unknown>(`/api/benches/${e(slug)}/interrupt`),
  restart: (slug: string) => post<unknown>(`/api/benches/${e(slug)}/restart`),
  environments: () => get<Environment[]>("/api/environments"),
  setEnvironment: (slug: string, path: string) => put<unknown>(`/api/benches/${e(slug)}/environment`, { path }),

  instruments: () => get<InstrumentInfo[]>("/api/instruments"),
  createInstrument: (name: string) => post<unknown>("/api/instruments", { name }),
  instrumentSource: async (name: string): Promise<string> => {
    const res = await fetch(`/instruments/${e(name)}/index.js`, { credentials: "same-origin" });
    if (!res.ok) throw new ApiError(`The instrument "${name}" could not be loaded.`, res.status);
    return res.text();
  },
  makeScene: (name: string, scene: { state: Record<string, unknown>; title: string; sources: string[]; guessed: string[]; replies: { ask: unknown; answer: unknown }[]; theme: string; look: Record<string, string> }) =>
    post<{ id: string; path: string; title: string }>(`/api/instruments/${e(name)}/scene`, scene),
  sceneUrl: (id: string) => `/api/scenes/${e(id)}`,
  saveStill: (id: string, png: string) => put<{ path: string }>(`/api/scenes/${e(id)}/still`, { png }),
  instrumentData: (name: string, params: unknown) => post<unknown>(`/api/instruments/${e(name)}/data`, { params }),

  downloadMeaning: () => post<{ ok: boolean }>("/api/meaning/download"),
  settings: () => get<Settings>("/api/settings"),
  saveSettings: (s: Settings) => put<Settings>("/api/settings", s),
  pairTab: () => post<{ qr_svg: string; address: string; expires: string | number }>("/api/pair/tab"),
  pairExtension: () => post<{ code: string }>("/api/pair/extension"),
  claimExtension: (code: string) => post<{ token: string }>("/api/pair/extension/claim", { code }),
  backup: () => post<{ path: string }>("/api/backup"),
};
