const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|igshid|si|pp|feature)$/;

export function cleanUrl(href: string): string {
  try {
    const u = new URL(href);
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return href;
  }
}

export function youtubeId(href: string): string | null {
  let u: URL;
  try { u = new URL(href); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else id = /^\/(?:embed|shorts|live|v)\/([^/?]+)/.exec(u.pathname)?.[1] ?? null;
  }
  return id && /^[\w-]{6,}$/.test(id) && id !== "videoseries" ? id : null;
}

/** A link back to this moment, where the site has a way to say it. Otherwise the clean page link. */
export function urlAtTime(href: string, second: number): string {
  const s = Math.max(0, Math.floor(second));
  const yt = youtubeId(href);
  if (yt) return `https://www.youtube.com/watch?v=${yt}&t=${s}s`;
  let u: URL;
  try { u = new URL(cleanUrl(href)); } catch { return href; }
  const host = u.hostname.replace(/^www\./, "");
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = /(\d{5,})/.exec(u.pathname)?.[1];
    if (id) return `https://vimeo.com/${id}#t=${s}s`;
  }
  if (host === "udemy.com" || host.endsWith(".udemy.com")) {
    u.searchParams.set("start", String(s));
    return u.toString();
  }
  if (host === "dailymotion.com") {
    u.searchParams.set("start", String(s));
    return u.toString();
  }
  return u.toString();
}

export function looksLikePlayer(src: string): boolean {
  return youtubeId(src) !== null || /player|vimeo|video|kaltura|wistia|jwp|panopto/i.test(src);
}

export function clock(second: number): string {
  const s = Math.max(0, Math.floor(second));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function hostOf(href: string | undefined): string | null {
  if (!href) return null;
  try {
    const u = new URL(href);
    return u.protocol === "http:" || u.protocol === "https:" ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}
