import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import type { StreamMessage } from "../types";
import { useLab } from "./store";

export interface Loaded<T> { data: T | null; error: string | null; reload: () => void; set: (v: T) => void }

/** Loads, and loads again when the stream says something relevant changed. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], on: StreamMessage["type"][] = []): Loaded<T> {
  const { subscribe, epoch } = useLab();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ticket = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(() => {
    const mine = ++ticket.current;
    loader.current().then(
      (d) => {
        if (mine !== ticket.current) return;
        setData(d);
        setError(null);
      },
      (e: Error) => {
        if (mine === ticket.current) setError(e.message);
      },
    );
  }, []);

  const key = JSON.stringify(deps);
  const previous = useRef(key);
  useEffect(() => {
    if (previous.current !== key) {
      previous.current = key;
      setData(null);
      setError(null);
    }
    reload();
  }, [key, epoch, reload]);

  const kinds = on.join(",");
  useEffect(() => {
    if (!kinds) return;
    let timer = 0;
    const off = subscribe((m) => {
      if (!kinds.split(",").includes(m.type)) return;
      clearTimeout(timer);
      timer = window.setTimeout(reload, 200);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [kinds, subscribe, reload]);

  return { data, error, reload, set: setData };
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title}. Peira Lab` : "Peira Lab";
  }, [title]);
}

/** File drop on an element. Stops propagation so the innermost target wins. */
export function useDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const has = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  return {
    over,
    props: {
      onDragOver(e: DragEvent) {
        if (!has(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      },
      onDragLeave(e: DragEvent) {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop(e: DragEvent) {
        setOver(false);
        if (!has(e)) return;
        e.preventDefault();
        e.stopPropagation();
        onFiles([...e.dataTransfer.files]);
      },
    },
  };
}

export const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable=true], .cm-editor");
