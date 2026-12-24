import type { Probe } from "./types";

const MIN_AREA = 160 * 90;

/** Higher is better; 0 means "not the thing being watched". */
export function videoScore(p: Probe): number {
  if (!p.hasVideo) return 0;
  const seen = p.visibleArea >= MIN_AREA;
  // Sound playing from a player scrolled out of view still counts.
  if (!seen) return p.playing && !p.muted ? 1 : 0;
  // A still video nobody has started, small on the page, is just part of an article.
  if (!p.playing && p.time <= 0 && p.visibleArea < p.viewportArea * 0.25) return 0;
  let score = p.visibleArea;
  if (p.decorative) score *= 0.05;
  else if (p.playing) score *= p.muted ? 2 : 4;
  else if (p.time > 0) score *= 1.5;
  return score;
}

export function chooseVideo<T extends Probe>(probes: T[]): T | null {
  let best: T | null = null;
  for (const p of probes) if (videoScore(p) > (best ? videoScore(best) : 0)) best = p;
  return best;
}
