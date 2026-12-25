// The earth a trail lies on. Six kinds, the same six as PEIRA's layers.
export const GROUNDS = ["Sand", "Soil", "Red earth", "Coal", "Limestone", "Shale"] as const;

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function groundOf(t: { slug: string; ground?: number | null }): number {
  return t.ground ?? hash(t.slug) % GROUNDS.length;
}

/** A torn upper edge, always the same for the same name. The lower corners stay square. */
export function torn(seed: string, depth = 22, points = 64): string {
  let s = hash(seed);
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x6d2b79f5) >>> 0) / 4294967296;
  // Two or three long swells, then the small breaks on top of them.
  const swell = [rnd() * 6.28, rnd() * 6.28, 1.2 + rnd() * 1.6, 3 + rnd() * 3] as const;
  const out: string[] = [];
  let jag = 0.5;
  for (let i = 0; i <= points; i++) {
    const x = Math.min(100, Math.max(0, ((i + (i && i < points ? (rnd() - 0.5) * 0.9 : 0)) / points) * 100));
    jag = jag * 0.45 + rnd() * 0.55;
    const long = 0.5 + 0.28 * Math.sin(swell[0] + (x / 100) * 6.28 * swell[2]) + 0.16 * Math.sin(swell[1] + (x / 100) * 6.28 * swell[3]);
    out.push(`${x.toFixed(2)}% ${(Math.min(1, Math.max(0, long * 0.62 + jag * 0.38)) * depth).toFixed(1)}px`);
  }
  return `polygon(${out.join(",")},100% 100%,0 100%)`;
}
