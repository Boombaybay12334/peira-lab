export interface Probe {
  url: string;
  hasVideo: boolean;
  playing: boolean;
  muted: boolean;
  decorative: boolean;
  visibleArea: number;
  viewportArea: number;
  time: number;
}

export interface Rect { x: number; y: number; width: number; height: number }

export interface VideoData {
  url: string;
  second: number;
  duration?: number;
  captions: string;
  picture?: string;
  /** "ok" has a picture; "tainted"/"black" may try a screenshot; "protected" never does. */
  frameState: "ok" | "tainted" | "black" | "protected" | "none";
  rect: Rect;
}

export interface PageInfo { url: string; title: string; course?: string; viewportWidth: number; viewportHeight: number }

export interface WebData {
  url: string;
  title: string;
  text: string;
  selection?: string;
  scroll: number;
}
