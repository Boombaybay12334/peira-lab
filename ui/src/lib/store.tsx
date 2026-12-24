// What every screen shares: the engine's state, the live stream, theme, toasts and undoable deletes.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, onReachability } from "../api";
import type { LabState, StreamMessage, Theme } from "../types";

export interface Toast { id: number; text: string; action?: { label: string; run: () => void } }

interface Lab {
  state: LabState | null;
  online: boolean;
  theme: Theme;
  setTheme: (t: Theme) => void;
  toasts: Toast[];
  say: (text: string, opts?: { action?: Toast["action"]; ms?: number }) => number;
  dismiss: (id: number) => void;
  fail: (error: unknown) => void;
  refresh: () => void;
  /** Hides the thing at once, deletes it in six seconds unless undone. */
  removeSoon: (key: string, label: string, run: (keepalive: boolean) => Promise<unknown>) => void;
  hidden: ReadonlySet<string>;
  subscribe: (fn: (m: StreamMessage) => void) => () => void;
  /** Rises when the engine comes back, so screens load again. */
  epoch: number;
}

const Ctx = createContext<Lab | null>(null);
export const useLab = (): Lab => useContext(Ctx)!;
export const UNDO_MS = 6000;

export const count = (v: number | unknown[] | undefined): number => (Array.isArray(v) ? v.length : v ?? 0);

export function LabProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LabState | null>(null);
  const [online, setOnline] = useState(true);
  const [epoch, setEpoch] = useState(0);
  const [theme, setThemeState] = useState<Theme>(() => (localStorage.getItem("peira.theme") === "day" ? "day" : "dusk"));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const subscribers = useRef(new Set<(m: StreamMessage) => void>());
  const pending = useRef(new Map<string, { timer: number; run: (k: boolean) => Promise<unknown> }>());
  const toastId = useRef(0);
  const wasOnline = useRef(true);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const say = useCallback<Lab["say"]>((text, opts) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, text, action: opts?.action }]);
    window.setTimeout(() => dismiss(id), opts?.ms ?? 4000);
    return id;
  }, [dismiss]);
  const fail = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.offline) return; // the offline banner says it
    say(error instanceof Error ? error.message : "Something went wrong. Try again.", { ms: 8000 });
  }, [say]);

  const refresh = useCallback(() => void api.state().then(setState, () => {}), []);

  useEffect(() => onReachability((ok) => {
    setOnline(ok);
    if (ok && !wasOnline.current) setEpoch((n) => n + 1);
    wasOnline.current = ok;
  }), []);
  useEffect(() => {
    refresh();
    api.settings().then((s) => setThemeState(s.theme), () => {});
  }, [refresh, epoch]);
  useEffect(() => {
    if (online) return;
    const t = window.setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [online, refresh]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("peira.theme", theme);
  }, [theme]);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    api.settings().then((s) => api.saveSettings({ ...s, theme: t })).catch(() => { /* still remembered in this browser */ });
  }, []);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let stream: EventSource | null = null;
    let retry = 0;
    const open = () => {
      stream = new EventSource("/api/stream");
      stream.onmessage = (ev) => {
        let msg: StreamMessage;
        try {
          msg = JSON.parse(ev.data as string) as StreamMessage;
        } catch {
          return;
        }
        subscribers.current.forEach((fn) => fn(msg));
        if (msg.type !== "run" && msg.type !== "progress") refresh();
      };
      stream.onerror = () => {
        if (stream?.readyState === EventSource.CLOSED) retry = window.setTimeout(open, 3000);
        refresh();
      };
    };
    open();
    return () => {
      stream?.close();
      clearTimeout(retry);
    };
  }, [refresh, epoch]);

  const subscribe = useCallback((fn: (m: StreamMessage) => void) => {
    subscribers.current.add(fn);
    return () => void subscribers.current.delete(fn);
  }, []);

  const commit = useCallback((key: string, keepalive: boolean) => {
    const item = pending.current.get(key);
    if (!item) return;
    pending.current.delete(key);
    clearTimeout(item.timer);
    item.run(keepalive).then(refresh, (e) => {
      setHidden((h) => new Set([...h].filter((k) => k !== key)));
      fail(e);
    });
  }, [fail, refresh]);
  const removeSoon = useCallback<Lab["removeSoon"]>((key, label, run) => {
    setHidden((h) => new Set([...h, key]));
    const timer = window.setTimeout(() => commit(key, false), UNDO_MS);
    pending.current.set(key, { timer, run });
    say(label, {
      ms: UNDO_MS,
      action: {
        label: "Undo",
        run: () => {
          clearTimeout(timer);
          pending.current.delete(key);
          setHidden((h) => new Set([...h].filter((k) => k !== key)));
        },
      },
    });
  }, [commit, say]);
  useEffect(() => {
    const flush = () => [...pending.current.keys()].forEach((k) => commit(k, true));
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [commit]);

  const value = useMemo<Lab>(
    () => ({ state, online, theme, setTheme, toasts, say, dismiss, fail, refresh, removeSoon, hidden, subscribe, epoch }),
    [state, online, theme, setTheme, toasts, say, dismiss, fail, refresh, removeSoon, hidden, subscribe, epoch],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
