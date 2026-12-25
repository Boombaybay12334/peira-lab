import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { plural } from "../lib/format";
import type { Trace as Pages } from "../types";

interface Props {
  of: Pages;
  /** Standing up, along the side of the reader. */
  upright?: boolean;
  /** The page on screen now. */
  here?: number;
  onGo?: (page: number) => void;
  /** Kept pages as buttons for the keyboard. Only where there is no other list of them. */
  buttons?: boolean;
}

const inside = (ranges: [number, number][], p: number) => ranges.some(([a, b]) => p >= a && p <= b);

export function inWordsTrace(t: Pages): string {
  const read = t.read.reduce((n, [a, b]) => n + b - a + 1, 0);
  const parts = [read ? `${plural(read, "page")} read` : "", t.kept.length ? `${plural(t.kept.length, "page")} kept` : ""].filter(Boolean);
  return `${t.title}, ${plural(t.pages, "page")}. ${parts.length ? parts.join(", ") : "Not opened yet"}.`;
}

/** A whole book, seen as the edge of its pages: lighter where it has been read, amber where something was kept. */
export function Trace({ of: t, upright, here, onGo, buttons }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const [tip, setTip] = useState<{ page: number; x: number; y: number } | null>(null);
  const [picture, setPicture] = useState(0);
  const n = Math.max(1, t.pages);
  const at = (p: number) => `${((p - 1) / n) * 100}%`;
  const long = (a: number, b: number) => `${((b - a + 1) / n) * 100}%`;
  const place = (a: number, b: number) => (upright ? { top: at(a), height: long(a, b) } : { left: at(a), width: long(a, b) });
  const go = onGo ?? ((p: number) => navigate(`/read/${t.doc}?page=${p}`));

  const pageAt = (e: PointerEvent | React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    const k = upright ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    const raw = Math.min(n, Math.max(1, Math.floor(k * n) + 1));
    // A kept page within a few pixels is almost certainly what was meant.
    const near = (5 / (upright ? r.height : r.width)) * n;
    const kept = t.kept.reduce<number | null>((best, p) => (Math.abs(p - raw) <= near && (best === null || Math.abs(p - raw) < Math.abs(best - raw)) ? p : best), null);
    return kept ?? raw;
  };

  // The picture follows once the pointer rests, so sweeping over a book doesn't draw every page of it.
  useEffect(() => {
    if (!tip) return setPicture(0);
    const timer = window.setTimeout(() => setPicture(tip.page), 110);
    return () => clearTimeout(timer);
  }, [tip?.page]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = tip && (t.kept.includes(tip.page) ? ", kept" : inside(t.read, tip.page) ? ", read" : inside(t.likely, tip.page) ? ", probably read" : "");
  return (
    <div
      ref={box}
      className={`trace${upright ? " trace-upright" : ""}`}
      role={buttons ? "group" : "img"}
      aria-label={inWordsTrace(t)}
      onPointerMove={(e) => {
        if (e.pointerType === "touch") return;
        const r = box.current!.getBoundingClientRect();
        setTip({ page: pageAt(e), x: upright ? r.left : e.clientX, y: upright ? e.clientY : r.top });
      }}
      onPointerLeave={() => setTip(null)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setTip(null);
        go(pageAt(e));
      }}
    >
      <span className="trace-body">
        {t.likely.map(([a, b]) => <i key={`l${a}`} className="trace-likely" style={place(a, b)} />)}
        {t.read.map(([a, b]) => <i key={`r${a}`} className="trace-read" style={place(a, b)} />)}
      </span>
      {t.kept.map((p) =>
        buttons ? (
          <button key={p} className="trace-kept" style={place(p, p)} onClick={(e) => { e.stopPropagation(); go(p); }} aria-label={`Kept, page ${p}. Go there`} />
        ) : (
          <i key={p} className="trace-kept" style={place(p, p)} />
        ),
      )}
      {here !== undefined && <i className="trace-here" style={upright ? { top: at(here + 0.5) } : { left: at(here + 0.5) }} />}
      {tip && createPortal(
        <div className={`trace-tip${upright ? " trace-tip-side" : ""}`} style={{ left: Math.min(window.innerWidth - 100, Math.max(100, tip.x)), top: tip.y }} aria-hidden="true">
          {picture > 0 && <img src={api.pageImageUrl(t.doc, picture, 320)} alt="" />}
          <span>Page {tip.page}{status}</span>
        </div>,
        document.body,
      )}
    </div>
  );
}
