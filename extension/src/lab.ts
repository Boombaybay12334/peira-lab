import { api } from "./api";

export const LAB = __API__;

export class LabDown extends Error {}
export class LabRefused extends Error {
  constructor(public status: number, detail: string) { super(detail); }
}

export async function token(): Promise<string | undefined> {
  return (await api.storage.local.get("token")).token as string | undefined;
}

export async function call<T = any>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
  const headers: Record<string, string> = {};
  if (auth) {
    const t = await token();
    if (!t) throw new LabRefused(401, "Not paired with the Lab yet");
    headers["X-Peira-Token"] = t;
  }
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(LAB + path, {
      method, headers, credentials: "omit",
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new LabDown("The Lab isn't running");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new LabRefused(res.status, (data as any)?.detail ?? `The Lab answered ${res.status}`);
  return data as T;
}
