import { hostOf } from "./url";

/** Reading is recorded only when the top page's host is exactly one that was switched on. */
export function siteIsOn(url: string | undefined, sites: readonly string[]): boolean {
  const host = hostOf(url);
  return host !== null && sites.includes(host);
}

export function originPattern(host: string): string {
  return `*://${host}/*`;
}

export function toggled(sites: readonly string[], host: string, on: boolean): string[] {
  const rest = sites.filter((s) => s !== host);
  return on ? [...rest, host].sort() : rest;
}
