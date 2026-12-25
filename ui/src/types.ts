// Shared shapes, following docs/CONTRACT.md.
export type Kind = "read" | "kept" | "watched" | "ran" | "broke" | "fixed" | "wrote";
export type TrailKind = "book" | "course" | "topic" | "project";
export type Theme = "dusk" | "day";

export interface Source {
  type: "pdf" | "web" | "video" | "photo" | "code" | "note";
  doc?: string | null;
  title?: string | null;
  page?: number | null;
  pages?: [number, number] | null;
  seconds?: number | null;
  url?: string | null;
  second?: number | null;
  course?: string | null;
  app?: string | null;
  from?: "tab" | "laptop" | "upload" | null;
}

export interface Code {
  cell?: string;
  source?: string;
  output?: string;
  error?: string;
  seconds?: number;
  fixes?: string;
  diff?: string;
}

export interface LabEvent {
  id: string;
  ts: string;
  trail: string;
  kind: Kind;
  source: Source;
  capture?: string | null;
  files?: string[];
  text?: string;
  caption?: string;
  marks?: string[];
  confidence?: number;
  likely?: boolean;
  session?: string;
  by?: string;
  code?: Code | null;
}

/** Which pages of one document have been read and kept, for drawing it. */
export interface Trace {
  doc: string;
  title: string;
  pages: number;
  kept: number[];
  read: [number, number][];
  likely: [number, number][];
  /** The page last touched. */
  at?: number | null;
}
export interface Trail {
  /** Which earth the trail lies on, 0 to 5. */
  ground?: number | null;
  traces?: Trace[];
  /** The last thing marked or written by the person. */
  said?: { text: string; page?: number | null; id: string; mark: boolean } | null;
  /** Where to carry on. */
  spot?: Source | null;
  last?: LabEvent | null;
  slug: string;
  title: string;
  kind: TrailKind;
  created: string;
  updated: string;
  counts: Partial<Record<"kept" | "read" | "watched" | "ran", number>>;
  sources: unknown[];
  cover: string | null;
}

export interface Session { id: string; start: string; end: string; events: LabEvent[] }
export interface TrailDetail { trail: Trail; sessions: Session[] }

export interface Link { paired: boolean; last_seen: string | null; name?: string | null }
export interface LabState {
  version: string;
  library: number | unknown[];
  trails: number | unknown[];
  tray: number | unknown[];
  meaning_search: boolean | string;
  tab: Link;
  extension: Link;
  screenshots_dir: string;
  skipped_today?: number;
  agent?: boolean;
  reader_ok?: boolean;
  reader_help?: string;
  meaning_status?: "off" | "needs download" | "preparing" | "ready";
}

export interface Ask {
  id: string;
  ts: string;
  agent: string;
  what: "run_code" | "add_to_bench";
  title: string;
  detail: string;
  lines?: number;
}

export interface TrayItem {
  id: string;
  ts: string;
  picture: string;
  text_preview: string;
  app: string | null;
  reason: string;
  near: { trail: string; title: string } | null;
  guess: { doc: string; title: string; page: number; confidence: number } | null;
}
export interface Placement { trail?: string; new_trail_title?: string; doc?: string; page?: number; caption?: string }

export interface Doc {
  ground?: number;
  trace?: Trace;
  last?: string | null;
  id: string;
  title: string;
  pages: number;
  kind: string;
  ready: boolean;
  progress: number;
  missing: boolean;
  trail: string | null;
}
export interface AddResult { added: unknown[]; skipped: { path: string; why: string }[] }

export interface SearchResult {
  type: "event" | "page";
  event?: LabEvent;
  doc?: string;
  title: string;
  page?: number;
  snippet_html: string;
  why: string[];
  trail?: string;
}
export interface SearchAnswer { results: SearchResult[]; took_ms: number; layers: string[] }
export interface ReviewItem { event: LabEvent; prompt: string }

export interface PeiraNode {
  kind: "page" | "cell" | "instrument";
  doc?: string;
  page?: number;
  cell?: string;
  name?: string;
  state?: Record<string, unknown>;
}
export interface CanvasNode {
  id: string;
  type: "text" | "file" | "link" | "group";
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  file?: string;
  url?: string;
  label?: string;
  color?: string;
  peira?: PeiraNode;
  [k: string]: unknown;
}
export type Side = "top" | "right" | "bottom" | "left";
export interface CanvasEdge { id: string; fromNode: string; toNode: string; fromSide?: Side; toSide?: Side; label?: string; [k: string]: unknown }
export interface Canvas { nodes: CanvasNode[]; edges: CanvasEdge[] }

export interface RunOutput {
  run?: string;
  running?: boolean;
  stream?: string;
  result?: string;
  images?: string[];
  error?: string;
}
export interface BenchInfo { slug: string; title: string; updated: string }
export interface Bench {
  slug: string;
  title: string;
  canvas: Canvas;
  cells: Record<string, string>;
  outputs: Record<string, unknown>;
}
export interface Version { id: string; ts: string }
export interface Environment { path: string; label: string; current: boolean }
/** `changed`: when its files were last saved. */
export interface InstrumentInfo { changed?: number; name: string; title: string; about: string; builtin: boolean; data: boolean }

export interface Settings {
  screenshots_dir: string;
  reading_apps: string[];
  send_all_apps: boolean;
  check_ins: boolean;
  meaning_search: boolean;
  theme: Theme;
  screenshot_cutoff: number;
  agent?: boolean;
}

export type StreamMessage =
  | { type: "event" | "tray" | "trail" | "library" | "progress" | "ask" | "bench" | "instrument" | "tab" | "extension" | "problem"; [k: string]: unknown }
  | {
      type: "run";
      bench: string;
      cell: string;
      run: string;
      part: "stream" | "result" | "image" | "error" | "done";
      [k: string]: unknown;
    };

export type NewNode = Pick<CanvasNode, "type" | "width" | "height" | "text" | "file" | "url" | "label" | "peira">;
