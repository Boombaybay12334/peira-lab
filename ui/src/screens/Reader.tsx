import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
import { api } from "../api";
import { Empty, Quiet } from "../components/ui";
import { typing, useLoad, useTitle } from "../lib/hooks";
import { newId, normalise } from "../lib/canvas";
import { useLab } from "../lib/store";
import { Trace } from "../components/Trace";
import { plural } from "../lib/format";
import { groundOf } from "../lib/ground";
import { snippetParts } from "../lib/snippet";
import { ReadClock } from "../lib/readclock";
import type { BenchInfo, Doc, Trace as Pages } from "../types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const posKey = (doc: string) => `peira.pos.${doc}`;
const ZOOMS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3];
const GAP = 20;

export function Reader() {
  const { doc = "" } = useParams();
  const library = useLoad(() => api.library(), [], ["library"]);
  const info = library.data?.find((d) => d.id === doc);
  useTitle(info?.title ?? "Reader");
  if (library.data && !info) return <Empty title="This book is not in the library"><p><Link to="/library">Go to the library</Link></p></Empty>;
  if (info?.missing) return <Empty title="The original file is missing"><p>Put it back where it was, or add it again from the <Link to="/library">library</Link>.</p></Empty>;
  if (!info) return library.error ? <Empty title="The library could not be opened"><p>{library.error}</p></Empty> : <Quiet />;
  return <Book key={doc} info={info} />;
}

function Book({ info }: { info: Doc }) {
  const ground = info.ground ?? groundOf({ slug: info.trail ?? info.id });
  const { fail, subscribe } = useLab();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [broken, setBroken] = useState("");
  const [ratio, setRatio] = useState(1.414);
  const [natural, setNatural] = useState(595);
  const [avail, setAvail] = useState(820);
  const [zoom, setZoom] = useState(() => Number(localStorage.getItem("peira.zoom")) || 1);
  const [page, setPage] = useState(1);
  const [jump, setJump] = useState("");
  const [flash, setFlash] = useState<{ text: string; n: number } | null>(null);
  const [trace, setTrace] = useState<Pages>(info.trace ?? { doc: info.id, title: info.title, pages: info.pages, kept: [], read: [], likely: [] });
  const [side, setSide] = useState<"contents" | "find" | null>(null);
  const [outline, setOutline] = useState<Heading[]>([]);
  const [words, setWords] = useState("");
  const [found, setFound] = useState<{ page: number; snippet_html: string }[] | null>(null);
  const [night, setNight] = useState(() => localStorage.getItem("peira.night") === "yes");
  const [bare, setBare] = useState(false);
  const [benchMenu, setBenchMenu] = useState<BenchInfo[] | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pageRef = useRef(1);
  const selection = useRef<{ text: string; page: number } | null>(null);

  const pages = pdf?.numPages ?? info.pages;
  const width = Math.round(Math.max(200, Math.min(avail - 24, 820)) * zoom);

  useEffect(() => {
    const task = pdfjs.getDocument({
      url: api.docFileUrl(info.id),
      cMapUrl: "/pdfjs/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
      wasmUrl: "/pdfjs/wasm/",
    });
    task.promise.then(async (d) => {
      const first = await d.getPage(1);
      const v = first.getViewport({ scale: 1 });
      setRatio(v.height / v.width);
      setNatural(v.width);
      setPdf(d);
    }).catch((e: Error) => {
      if (!/destroyed/i.test(e.message)) setBroken("This PDF could not be opened. If it is large it may still be copying; try again in a moment.");
    });
    return () => void task.destroy();
  }, [info.id]);

  // Read and kept pages, as they change.
  useEffect(() => {
    let timer = 0;
    const load = () => api.library().then((all) => {
      const mine = all.find((d) => d.id === info.id)?.trace;
      if (mine) setTrace(mine);
    }, () => {});
    const off = subscribe((m) => {
      if (m.type !== "event") return;
      clearTimeout(timer);
      timer = window.setTimeout(load, 300);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [info.id, subscribe]);

  useEffect(() => {
    if (!pdf) return;
    let alive = true;
    readOutline(pdf).then((o) => alive && setOutline(o), () => {});
    return () => void (alive = false);
  }, [pdf]);

  useEffect(() => {
    const q = words.trim();
    if (q.length < 2) return setFound(null);
    const timer = window.setTimeout(() => api.findInBook(info.id, q).then((r) => setFound(r.pages), fail), 180);
    return () => clearTimeout(timer);
  }, [words, info.id, fail]);

  const toggleNight = useCallback(() => setNight((n) => {
    localStorage.setItem("peira.night", n ? "no" : "yes");
    return !n;
  }), []);
  // Just the page: the rail and the bar step aside.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-bare", bare);
    return () => document.documentElement.removeAttribute("data-bare");
  }, [bare]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setAvail(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pdf]);

  const goTo = useCallback((n: number) => {
    const target = Math.min(pages, Math.max(1, Math.round(n)));
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${target}"]`);
    if (el) scroller.current!.scrollTop = el.offsetTop - GAP / 2;
    pageRef.current = target;
    setPage(target);
  }, [pages]);

  // First arrival: the address wins, then the remembered place.
  const wanted = Number(params.get("page"));
  useEffect(() => {
    if (!pdf) return;
    goTo(wanted || Number(localStorage.getItem(posKey(info.id))) || info.trace?.at || 1);
    scroller.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf, wanted]);

  // Keep the same page in view when the width changes.
  useEffect(() => {
    if (pdf) goTo(pageRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  const onScroll = () => {
    const el = scroller.current!;
    const middle = el.scrollTop + el.clientHeight * 0.4;
    const nodes = el.querySelectorAll<HTMLElement>("[data-page]");
    let lo = 0;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (nodes[mid]!.offsetTop <= middle) lo = mid;
      else hi = mid - 1;
    }
    const now = lo + 1;
    if (now !== pageRef.current) {
      pageRef.current = now;
      setPage(now);
      localStorage.setItem(posKey(info.id), String(now));
    }
  };

  // Honest reading time: only while the window is visible and someone has stirred lately.
  useEffect(() => {
    if (!pdf) return;
    const reading = new ReadClock((p, seconds, leaving) => void api.read(info.id, p, seconds, leaving).catch(() => {}));
    const stir = () => reading.stir(Date.now());
    const tick = window.setInterval(() => reading.tick(pageRef.current, Date.now(), document.visibilityState === "visible"), 1000);
    const hide = () => document.visibilityState === "hidden" && reading.flush(true);
    const gone = () => reading.flush(true);
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    events.forEach((n) => window.addEventListener(n, stir, { passive: true }));
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", gone);
    stir();
    return () => {
      clearInterval(tick);
      events.forEach((n) => window.removeEventListener(n, stir));
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", gone);
      reading.flush(true);
    };
  }, [pdf, info.id]);

  useEffect(() => {
    const onSelect = () => {
      const s = window.getSelection();
      const text = s?.toString().trim() ?? "";
      const host = s?.anchorNode?.parentElement?.closest<HTMLElement>("[data-page]");
      if (text && host) selection.current = { text, page: Number(host.dataset.page) };
      else if (!document.activeElement?.closest(".reader-bar")) selection.current = null;
    };
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, []);

  const keeping = useRef(false);
  const keep = useCallback(() => {
    if (keeping.current) return;
    keeping.current = true;
    const sel = selection.current;
    const p = sel?.page ?? pageRef.current;
    api.keepPage(info.id, p, sel?.text).then(
      () => {
        setTrace((t) => ({ ...t, kept: [...new Set([...t.kept, p])].sort((a, b) => a - b) }));
        setFlash({ text: sel ? `Kept the lines, page ${p}` : `Kept, page ${p}`, n: Date.now() });
      },
      fail,
    ).finally(() => (keeping.current = false));
  }, [info.id, fail]);
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(t);
  }, [flash]);

  const step = useCallback((dir: 1 | -1) => {
    setZoom((z) => {
      const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))] ?? 1;
      localStorage.setItem("peira.zoom", String(next));
      return next;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !document.querySelector("dialog[open]")) {
        e.preventDefault(); // the browser can only search the few pages that are drawn
        setBare(false);
        setSide("find");
        document.getElementById("find-in-book")?.focus();
        return;
      }
      if (e.key === "Escape") {
        setBare(false);
        setSide(null);
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (e.key === "k" || e.key === "K") {
        e.preventDefault();
        keep();
      } else if (e.key === "+" || e.key === "=") step(1);
      else if (e.key === "-") step(-1);
      else if (e.key === "n") toggleNight();
      else if (e.key === "c" && outline.length) setSide((s) => (s === "contents" ? null : "contents"));
      else if (e.key === "f") {
        if (!bare) setFlash({ text: "Press F to bring everything back", n: Date.now() });
        setBare(!bare);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keep, step, toggleNight, outline.length, bare]);

  const toBench = async (slug: string | null) => {
    setBenchMenu(null);
    try {
      const target = slug ?? (await api.createBench(`${info.title}, page ${pageRef.current}`)).slug;
      const bench = await api.bench(target);
      const canvas = normalise(bench.canvas);
      const right = canvas.nodes.length ? Math.max(...canvas.nodes.map((n) => n.x + n.width)) + 60 : 0;
      const top = canvas.nodes.length ? Math.min(...canvas.nodes.map((n) => n.y)) : 0;
      const pageId = newId();
      const cellNode = newId();
      const cell = newId("c");
      canvas.nodes.push(
        { id: pageId, type: "file", file: `${info.title}.pdf`, x: right, y: top, width: 420, height: 620, peira: { kind: "page", doc: info.id, page: pageRef.current } },
        { id: cellNode, type: "file", file: `cells/${cell}.py`, x: right + 460, y: top, width: 480, height: 320, peira: { kind: "cell", cell } },
      );
      canvas.edges.push({ id: newId("e"), fromNode: pageId, fromSide: "right", toNode: cellNode, toSide: "left" });
      await api.saveBench(target, { canvas, cells: { ...bench.cells, [cell]: "" } });
      navigate(`/b/${target}`);
    } catch (e) {
      fail(e);
    }
  };

  if (broken) return <Empty title="The book could not be opened"><p>{broken}</p></Empty>;

  return (
    <div className={`reader${night ? " night" : ""}`} data-ground={ground}>
      <div className="reader-bar">
        <h1 title={info.title}>{info.trail ? <Link to={`/t/${info.trail}`}>{info.title}</Link> : info.title}</h1>
        <div className="reader-looks">
          {outline.length > 0 && <button className="link" aria-expanded={side === "contents"} onClick={() => setSide(side === "contents" ? null : "contents")} aria-keyshortcuts="c">Contents</button>}
          <button className="link" aria-expanded={side === "find"} onClick={() => setSide(side === "find" ? null : "find")} aria-keyshortcuts="Control+f">Find</button>
          <button className="link" aria-pressed={night} onClick={toggleNight} aria-keyshortcuts="n">{night ? "Paper page" : "Night page"}</button>
        </div>
        <form
          className="page-jump"
          onSubmit={(e) => {
            e.preventDefault();
            if (Number(jump)) goTo(Number(jump));
            setJump("");
            scroller.current?.focus();
          }}
        >
          <label>
            Page
            <input inputMode="numeric" aria-label="Page number" value={jump} placeholder={String(page)} onChange={(e) => setJump(e.target.value.replace(/\D/g, ""))} />
          </label>
          <span className="quiet">of {pages}</span>
        </form>
        <div className="zoom" role="group" aria-label="Zoom">
          <button className="tool" onClick={() => step(-1)} aria-label="Smaller">−</button>
          <span>{Math.round(zoom * 100)}%</span>
          <button className="tool" onClick={() => step(1)} aria-label="Larger">+</button>
        </div>
        <button className="button" onMouseDown={(e) => e.preventDefault()} onClick={keep} aria-keyshortcuts="k">
          Keep <kbd>K</kbd>
        </button>
        <div className="menu-wrap">
          <button
            className="link"
            aria-expanded={!!benchMenu}
            onClick={() => (benchMenu ? setBenchMenu(null) : api.benches().then(setBenchMenu, fail))}
          >
            Put beside code
          </button>
          {benchMenu && (
            <ul className="menu" onKeyDown={(e) => e.key === "Escape" && setBenchMenu(null)}>
              <li><button onClick={() => void toBench(null)} autoFocus>A new bench</button></li>
              {benchMenu.map((b) => <li key={b.slug}><button onClick={() => void toBench(b.slug)}>{b.title}</button></li>)}
            </ul>
          )}
        </div>
      </div>
      <div className="reader-body">
        {side === "contents" && (
          <nav className="reader-side" aria-label="Contents">
            <ul>
              {outline.map((h, i) => {
                const now = h.page <= page && (outline[i + 1]?.page ?? Infinity) > page;
                return (
                  <li key={i} style={{ paddingLeft: `${h.depth * 0.9}rem` }} ref={now ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}>
                    <button onClick={() => goTo(h.page)} aria-current={now || undefined}><span>{h.title}</span><span className="quiet">{h.page}</span></button>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
        {side === "find" && (
          <section className="reader-side" aria-label="Find in this book">
            <input id="find-in-book" type="search" autoFocus placeholder="Words in this book" aria-label="Words in this book" value={words} onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !found?.length) return;
                const next = e.shiftKey ? [...found].reverse().find((f) => f.page < pageRef.current) ?? found.at(-1)! : found.find((f) => f.page > pageRef.current) ?? found[0]!;
                goTo(next.page);
              }}
            />
            <p className="quiet" role="status">
              {!found ? "Enter goes to the next page that has them." : !found.length ? (info.ready ? "Not in this book." : "Not found yet. The book is still being read in.") : `On ${plural(found.length, "page")}.`}
            </p>
            <ul>
              {found?.map((f) => (
                <li key={f.page} ref={f.page === page ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}>
                  <button onClick={() => goTo(f.page)} aria-current={f.page === page || undefined}>
                    <span className="snippet">{snippetParts(f.snippet_html).map((p, j) => (p.mark ? <mark key={j}>{p.text}</mark> : p.text))}</span>
                    <span className="quiet">{f.page}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="pages" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label={`${info.title}, pages`}>
          {!pdf && <Quiet label="Opening the book" />}
          {pdf && Array.from({ length: pdf.numPages }, (_, i) => (
            <PageView key={i} pdf={pdf} n={i + 1} width={width} ratio={ratio} natural={natural} root={scroller} find={side === "find" ? words : ""} />
          ))}
        </div>
        <Trace of={{ ...trace, pages }} upright here={page} onGo={goTo} buttons />
      </div>
      <div className="kept-flash" role="status">{flash && <span key={flash.n}>{flash.text}</span>}</div>
    </div>
  );
}

interface PageProps {
  pdf: PDFDocumentProxy;
  n: number;
  width: number;
  ratio: number;
  natural: number;
  root: React.RefObject<HTMLDivElement>;
  find: string;
}

interface Heading { title: string; page: number; depth: number }

/** The book's own table of contents, two levels deep, with page numbers. */
async function readOutline(pdf: PDFDocumentProxy): Promise<Heading[]> {
  const out: Heading[] = [];
  const walk = async (items: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>, depth: number): Promise<void> => {
    for (const item of items ?? []) {
      if (out.length > 1500) return;
      try {
        const dest = typeof item.dest === "string" ? await pdf.getDestination(item.dest) : item.dest;
        const ref = dest?.[0] as unknown;
        const page = typeof ref === "number" ? ref + 1 : ref ? (await pdf.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1 : 0;
        if (page && item.title.trim()) out.push({ title: item.title.trim(), page, depth });
      } catch { /* a heading that leads nowhere is left out */ }
      if (depth < 1) await walk(item.items, depth + 1);
    }
  };
  await walk(await pdf.getOutline(), 0);
  return out;
}

/** Drawn only while near the screen. */
const PageView = memo(function PageView({ pdf, n, width, ratio, natural, root, find }: PageProps) {
  const host = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [own, setOwn] = useState<number | null>(null);
  const [drawn, setDrawn] = useState(0);

  useEffect(() => {
    const io = new IntersectionObserver(([entry]) => setNear(entry!.isIntersecting), { root: root.current, rootMargin: "1200px 0px" });
    io.observe(host.current!);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    const el = host.current!;
    if (!near) return;
    let stopped = false;
    let task: RenderTask | null = null;
    let text: InstanceType<typeof pdfjs.TextLayer> | null = null;
    const canvas = document.createElement("canvas");
    const layer = document.createElement("div");
    layer.className = "textLayer";
    void (async () => {
      const page = await pdf.getPage(n);
      if (stopped) return;
      const base = page.getViewport({ scale: 1 });
      setOwn(base.height / base.width);
      const scale = width / (base.width || natural);
      const viewport = page.getViewport({ scale });
      // Sharp on dense screens, without asking for more memory than a canvas may have.
      const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(16_000_000 / (viewport.width * viewport.height)));
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      task = page.render({ canvas, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
      await task.promise;
      if (stopped) return;
      layer.style.setProperty("--total-scale-factor", String(scale));
      layer.style.setProperty("--scale-factor", String(scale));
      el.replaceChildren(canvas, layer);
      text = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport });
      await text.render();
      if (!stopped) setDrawn((d) => d + 1);
    })().catch(() => { /* cancelled, or the page is damaged: the blank sheet stays */ });
    return () => {
      stopped = true;
      task?.cancel();
      text?.cancel();
    };
  }, [near, pdf, n, width, natural]);

  useEffect(() => {
    if (!near) host.current!.replaceChildren();
  }, [near]);

  // Words being looked for are lit on the page itself.
  useEffect(() => {
    const sought = find.match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 1) ?? [];
    const layer = host.current!.querySelector(".textLayer");
    if (!layer) return;
    layer.querySelectorAll("b").forEach((b) => {
      const line = b.parentElement!;
      b.replaceWith(b.textContent!);
      line.normalize();
    });
    if (!sought.length) return;
    const parts = new RegExp(`(?<![\\p{L}\\p{N}])(${sought.join("|")})`, "giu"); // letters and digits only, so nothing to escape
    layer.querySelectorAll("span").forEach((line) => {
      if (line.childElementCount) return;
      const bits = line.textContent!.split(parts);
      if (bits.length < 2) return;
      line.replaceChildren(...bits.filter(Boolean).map((t) => {
        if (!sought.some((w) => w.toLowerCase() === t.toLowerCase())) return t;
        const b = document.createElement("b");
        b.textContent = t;
        return b;
      }));
    });
  }, [find, drawn]);

  return <div ref={host} className="sheet" data-page={n} aria-label={`Page ${n}`} role="region" style={{ width, height: Math.round(width * (own ?? ratio)) }} />;
});
