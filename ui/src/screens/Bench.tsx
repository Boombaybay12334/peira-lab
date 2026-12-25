import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent } from "react";
import { useParams } from "react-router-dom";
import { api } from "../api";
import { NodeBody, nodeTitle, type NodeContext } from "../components/NodeBody";
import { Resource } from "../components/ui";
import { addRunPart, beside, edgePath, newId, normalise, savedOutput } from "../lib/canvas";
import { safeUrl, when } from "../lib/format";
import { typing, useLoad, useTitle } from "../lib/hooks";
import { Saver, type SaveState } from "../lib/saver";
import { useLab } from "../lib/store";
import type { Bench, Canvas, CanvasNode, NewNode, RunOutput, Version } from "../types";

interface View { x: number; y: number; k: number }
const MIN_K = 0.2;
const MAX_K = 2;

export function BenchScreen() {
  const { slug = "" } = useParams();
  const res = useLoad(() => api.bench(slug), [slug]);
  const [restored, setRestored] = useState(0);
  useTitle(res.data?.title ?? "Bench");
  return (
    <Resource res={res}>
      {(bench) => (
        <Surface
          key={`${bench.slug}-${restored}`}
          bench={bench}
          onRestored={async () => {
            res.set(await api.bench(slug));
            setRestored((n) => n + 1);
          }}
        />
      )}
    </Resource>
  );
}

function Surface({ bench, onRestored }: { bench: Bench; onRestored: () => Promise<void> }) {
  const { fail, say, subscribe } = useLab();
  const slug = bench.slug;
  const [canvas, setCanvas] = useState<Canvas>(() => normalise(bench.canvas));
  const [cells, setCells] = useState<Record<string, string>>(bench.cells ?? {});
  const [title, setTitle] = useState(bench.title);
  const [outputs, setOutputs] = useState<Record<string, RunOutput>>(() =>
    Object.fromEntries(Object.entries(bench.outputs ?? {}).map(([k, v]) => [k, savedOutput(v)])),
  );
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<{ from: string; x?: number; y?: number } | null>(null);
  const [panel, setPanel] = useState<"add" | "versions" | null>(null);
  const [versions, setVersions] = useState<Version[]>([]);
  const docs = useLoad(() => api.library(), [], ["library"]);
  const instruments = useLoad(() => api.instruments(), [], ["instrument"]);
  const environments = useLoad(() => api.environments().catch(() => []), [slug]);
  const stage = useRef<HTMLDivElement>(null);

  // The saver always reads the newest content.
  const latest = useRef({ canvas, cells, title });
  latest.current = { canvas, cells, title };
  const saver = useRef<Saver>();
  if (!saver.current) saver.current = new Saver((keepalive) => api.saveBench(slug, latest.current, keepalive), setSaveState);

  const edit = useCallback((change: (c: Canvas) => Canvas) => {
    setCanvas((c) => {
      const next = change(c);
      latest.current = { ...latest.current, canvas: next };
      return next;
    });
    saver.current!.touch();
  }, []);
  const update = useCallback((id: string, change: Partial<CanvasNode>) => edit((c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, ...change } : n)) })), [edit]);
  const setCell = (cell: string, source: string) => {
    latest.current = { ...latest.current, cells: { ...latest.current.cells, [cell]: source } };
    setCells(latest.current.cells);
    saver.current!.touch();
  };

  useEffect(() => {
    const s = saver.current!;
    const warn = (e: BeforeUnloadEvent) => {
      if (!s.dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const leave = () => void s.flush(true);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("pagehide", leave);
      void s.flush();
    };
  }, []);

  // Something an agent was allowed to add must appear, and must not be overwritten by the next save.
  useEffect(() => {
    const merge = () =>
      void api.bench(slug).then((fresh) => {
        const theirs = normalise(fresh.canvas);
        const mine = latest.current.canvas;
        const nodes = theirs.nodes.filter((n) => String((n.peira as { by?: string } | undefined)?.by ?? "").startsWith("agent") && !mine.nodes.some((m) => m.id === n.id));
        const edges = theirs.edges.filter((e) => !mine.edges.some((m) => m.id === e.id));
        const added = Object.entries(fresh.cells ?? {}).filter(([k]) => !(k in latest.current.cells));
        if (!nodes.length && !edges.length && !added.length) return;
        latest.current = { ...latest.current, cells: { ...latest.current.cells, ...Object.fromEntries(added) } };
        setCells(latest.current.cells);
        edit((c) => ({ ...c, nodes: [...c.nodes, ...nodes], edges: [...c.edges, ...edges] }));
      }, () => {});
    window.addEventListener("peira:allowed", merge);
    const unhear = subscribe((m) => m.type === "bench" && m.bench === slug && merge());
    return () => {
      window.removeEventListener("peira:allowed", merge);
      unhear();
    };
  }, [slug, edit, subscribe]);

  useEffect(() => subscribe((m) => {
    if (m.type !== "run" || m.bench !== slug) return;
    setOutputs((o) => ({ ...o, [m.cell]: addRunPart(o[m.cell] ?? {}, m) }));
  }), [subscribe, slug]);

  const runCell = (nodeId: string, cell: string) => {
    setOutputs((o) => ({ ...o, [cell]: { running: true } }));
    api.run(slug, cell, latest.current.cells[cell] ?? "", beside(latest.current.canvas, nodeId)).catch((e: Error) => {
      setOutputs((o) => ({ ...o, [cell]: { running: false, error: e.message } }));
    });
  };

  const fit = useCallback(() => {
    const el = stage.current;
    const nodes = latest.current.canvas.nodes;
    if (!el || !nodes.length) return setView({ x: 40, y: 40, k: 1 });
    const x0 = Math.min(...nodes.map((n) => n.x));
    const y0 = Math.min(...nodes.map((n) => n.y));
    const w = Math.max(...nodes.map((n) => n.x + n.width)) - x0;
    const h = Math.max(...nodes.map((n) => n.y + n.height)) - y0;
    const k = Math.max(MIN_K, Math.min(1, (el.clientWidth - 48) / w, (el.clientHeight - 48) / h));
    // On a narrow screen start at the first node rather than shrinking everything away.
    if (el.clientWidth < 700) return setView({ x: 12 - x0 * 0.75, y: 12 - y0 * 0.75, k: 0.75 });
    setView({ x: (el.clientWidth - w * k) / 2 - x0 * k, y: Math.max(24, (el.clientHeight - h * k) / 2) - y0 * k, k });
  }, []);
  useEffect(fit, [fit]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    setView((v) => {
      const el = stage.current!;
      const px = cx ?? el.clientWidth / 2;
      const py = cy ?? el.clientHeight / 2;
      const k = Math.min(MAX_K, Math.max(MIN_K, v.k * factor));
      return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    });
  }, []);

  useEffect(() => {
    const el = stage.current!;
    const wheel = (e: WheelEvent) => {
      const zooming = e.ctrlKey || e.metaKey;
      const inner = (e.target as HTMLElement).closest(".node-body");
      if (!zooming && inner) return; // let the node scroll
      e.preventDefault();
      const box = el.getBoundingClientRect();
      if (zooming) zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - box.left, e.clientY - box.top);
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt]);

  const toWorld = (clientX: number, clientY: number) => {
    const box = stage.current!.getBoundingClientRect();
    return { x: (clientX - box.left - view.x) / view.k, y: (clientY - box.top - view.y) / view.k };
  };

  /** Follows one pointer until it lifts. */
  const drag = (e: RPointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: (ev: PointerEvent) => void) => {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const onMove = (ev: PointerEvent) => move(ev.clientX - x0, ev.clientY - y0, ev);
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("dragging");
      end?.(ev);
    };
    document.body.classList.add("dragging"); // keeps frames from swallowing the pointer
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const connect = (from: string, to: string) => {
    setConnecting(null);
    if (from === to || latest.current.canvas.edges.some((e) => e.fromNode === from && e.toNode === to)) return;
    edit((c) => ({ ...c, edges: [...c.edges, { id: newId("e"), fromNode: from, toNode: to }] }));
  };

  const remove = (node: CanvasNode) => {
    const edges = latest.current.canvas.edges.filter((e) => e.fromNode === node.id || e.toNode === node.id);
    edit((c) => ({ ...c, nodes: c.nodes.filter((n) => n.id !== node.id), edges: c.edges.filter((e) => !edges.includes(e)) }));
    // The cell's file stays in the bench, so Undo brings everything back.
    say("Removed from the bench", {
      ms: 6000,
      action: { label: "Undo", run: () => edit((c) => ({ ...c, nodes: [...c.nodes, node], edges: [...c.edges, ...edges] })) },
    });
  };

  const add = (partial: NewNode) => {
    const el = stage.current!;
    const centre = toWorld(el.getBoundingClientRect().left + el.clientWidth / 2, el.getBoundingClientRect().top + el.clientHeight / 2);
    const id = newId();
    let x = Math.round(centre.x - partial.width / 2);
    let y = Math.round(centre.y - partial.height / 2);
    while (latest.current.canvas.nodes.some((n) => Math.abs(n.x - x) < 24 && Math.abs(n.y - y) < 24)) {
      x += 32;
      y += 32;
    }
    const node = { ...partial, id, x, y } as CanvasNode;
    edit((c) => ({ ...c, nodes: node.type === "group" ? [node, ...c.nodes] : [...c.nodes, node] }));
    setPanel(null);
    if (node.type === "text") setEditing(id);
  };

  const nodeKeys = (e: KeyboardEvent, n: CanvasNode) => {
    if (e.target !== e.currentTarget) return;
    const step = e.shiftKey ? 80 : 16;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (d[e.key]) {
      e.preventDefault();
      const [dx, dy] = d[e.key]!;
      update(n.id, e.altKey ? { width: Math.max(160, n.width + dx), height: Math.max(80, n.height + dy) } : { x: n.x + dx, y: n.y + dy });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove(n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (connecting) connect(connecting.from, n.id);
      else if (n.type === "text") setEditing(n.id);
      else e.currentTarget.querySelector<HTMLElement>(".cm-content, button, a, input")?.focus();
    }
  };

  const ctx: NodeContext = { slug, publishing, setPublishing, docs: docs.data ?? [], instruments: instruments.data ?? [], cells, outputs, setCell, runCell, update, editing, setEditing };
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]));
  const from = connecting && byId.get(connecting.from);

  return (
    <div
      className="bench"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !typing(e.target)) {
          setConnecting(null);
          setPanel(null);
        }
      }}
    >
      <div className="bench-bar">
        <input
          className="bench-title"
          aria-label="Bench title"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            latest.current = { ...latest.current, title: e.target.value };
            saver.current!.touch();
          }}
        />
        <span className={`save-state ${saveState}`} role="status">
          {saveState === "saved" ? "Saved" : saveState === "failed" ? "Not saved yet. Trying again; keep this window open." : "Saving"}
        </span>
        <div className="bench-tools">
          <button className="button" aria-expanded={panel === "add"} onClick={() => setPanel(panel === "add" ? null : "add")}>Add</button>
          <button
            className="link"
            aria-expanded={panel === "versions"}
            onClick={async () => {
              if (panel === "versions") return setPanel(null);
              await saver.current!.flush();
              api.versions(slug).then((v) => {
                setVersions(v);
                setPanel("versions");
              }, fail);
            }}
          >
            Earlier copies
          </button>
          <button className="link" onClick={() => api.interrupt(slug).then(() => say("Stopped"), fail)}>Stop code</button>
          <button className="link" onClick={() => api.restart(slug).then(() => { setOutputs({}); say("Python restarted"); }, fail)}>Restart Python</button>
          {!!environments.data?.length && (
            <select
              aria-label="Python environment"
              value={environments.data.find((e) => e.current)?.path ?? ""}
              onChange={(e) => api.setEnvironment(slug, e.target.value).then(environments.reload, fail)}
            >
              {environments.data.map((e) => <option key={e.path} value={e.path}>{e.label}</option>)}
            </select>
          )}
        </div>
      </div>

      {panel === "add" && <AddMenu ctx={ctx} add={add} setCell={setCell} onInstrumentMade={instruments.reload} />}
      {panel === "versions" && (
        <div className="drawer" role="group" aria-label="Earlier copies">
          {versions.length ? (
            <ul>
              {versions.map((v) => (
                <li key={v.id}>
                  <span>{when(v.ts)}</span>
                  <button
                    className="link"
                    onClick={async () => {
                      try {
                        await saver.current!.flush();
                        await api.restoreVersion(slug, v.id);
                        await onRestored();
                        say("Restored that copy");
                      } catch (e) {
                        fail(e);
                      }
                    }}
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quiet">No earlier copies yet.</p>
          )}
        </div>
      )}
      {connecting && <p className="connect-hint" role="status">Choose what to connect to: click it, or focus it and press Enter. Escape cancels.</p>}

      <div
        ref={stage}
        className="stage"
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${28 * view.k}px ${28 * view.k}px` }}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains("world")) return;
          (document.activeElement as HTMLElement | null)?.blur();
          setPanel(null);
          const start = view;
          drag(e, (dx, dy) => setView({ ...start, x: start.x + dx, y: start.y + dy }));
        }}
      >
        <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="edges" aria-hidden="true">
            {canvas.edges.map((edge) => {
              const a = byId.get(edge.fromNode);
              const b = byId.get(edge.toNode);
              return a && b ? <path key={edge.id} d={edgePath(a, b, edge)} /> : null;
            })}
            {from && connecting.x !== undefined && <path className="pending" d={`M ${from.x + from.width} ${from.y + from.height / 2} L ${connecting.x} ${connecting.y}`} />}
          </svg>
          {canvas.edges.map((edge) => {
            const a = byId.get(edge.fromNode);
            const b = byId.get(edge.toNode);
            if (!a || !b) return null;
            return (
              <button
                key={edge.id}
                className="edge-cut"
                style={{ left: (a.x + a.width / 2 + b.x + b.width / 2) / 2, top: (a.y + a.height / 2 + b.y + b.height / 2) / 2 }}
                aria-label={`Remove the line from ${nodeTitle(a, ctx)} to ${nodeTitle(b, ctx)}`}
                onClick={() => edit((c) => ({ ...c, edges: c.edges.filter((x) => x.id !== edge.id) }))}
              >
                ×
              </button>
            );
          })}
          {canvas.nodes.map((n) => (
            <div
              key={n.id}
              className={`node node-${n.peira?.kind ?? n.type}`}
              data-node={n.id}
              tabIndex={0}
              role="group"
              aria-label={`${nodeTitle(n, ctx)}. Arrows move, Alt and arrows resize, Delete removes.`}
              style={{ left: n.x, top: n.y, width: n.width, height: n.height }}
              onKeyDown={(e) => nodeKeys(e, n)}
              onPointerDownCapture={(e) => {
                if (connecting && connecting.from !== n.id) {
                  e.stopPropagation();
                  e.preventDefault();
                  connect(connecting.from, n.id);
                }
              }}
            >
              <div
                className="node-head"
                onPointerDown={(e) => {
                  if ((e.target as HTMLElement).closest("button, input")) return;
                  (e.currentTarget.parentElement as HTMLElement).focus({ preventScroll: true });
                  const start = { x: n.x, y: n.y };
                  drag(e, (dx, dy) => update(n.id, { x: Math.round(start.x + dx / view.k), y: Math.round(start.y + dy / view.k) }));
                }}
              >
                {n.type === "group" ? (
                  <input aria-label="Group name" placeholder="Group" value={n.label ?? ""} onChange={(e) => update(n.id, { label: e.target.value })} />
                ) : (
                  <span>{nodeTitle(n, ctx)}</span>
                )}
                {n.peira?.kind === "instrument" && <button className="node-act" aria-label="Make a PEIRA scene from this" title="Make a PEIRA scene from this" onClick={() => setPublishing(n.id)}>Export</button>}
                <button className="node-act" aria-label="Connect to another" onClick={() => setConnecting({ from: n.id })}>Link</button>
                <button className="node-act" aria-label="Remove from the bench" onClick={() => remove(n)}>×</button>
              </div>
              {n.type !== "group" && <div className="node-body"><NodeBody node={n} ctx={ctx} /></div>}
              <span
                className="port"
                aria-hidden="true"
                onPointerDown={(e) => {
                  setConnecting({ from: n.id });
                  drag(
                    e,
                    (_x, _y, ev) => setConnecting({ from: n.id, ...toWorld(ev.clientX, ev.clientY) }),
                    (ev) => {
                      const to = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-node]")?.dataset.node;
                      if (to) connect(n.id, to);
                      else setConnecting(null);
                    },
                  );
                }}
              />
              <span
                className="resize"
                aria-hidden="true"
                onPointerDown={(e) => {
                  const start = { w: n.width, h: n.height };
                  drag(e, (dx, dy) => update(n.id, { width: Math.max(160, Math.round(start.w + dx / view.k)), height: Math.max(80, Math.round(start.h + dy / view.k)) }));
                }}
              />
            </div>
          ))}
        </div>
        {!canvas.nodes.length && <p className="stage-empty">An empty bench. Choose Add to put a page, a note or some code on it.</p>}
        <div className="zoom stage-zoom" role="group" aria-label="Zoom" onPointerDown={(e) => e.stopPropagation()}>
          <button className="tool" aria-label="Zoom out" onClick={() => zoomAt(0.8)}>−</button>
          <span>{Math.round(view.k * 100)}%</span>
          <button className="tool" aria-label="Zoom in" onClick={() => zoomAt(1.25)}>+</button>
          <button className="tool" onClick={fit}>Fit</button>
        </div>
      </div>
    </div>
  );
}

function AddMenu({ ctx, add, setCell, onInstrumentMade }: {
  ctx: NodeContext;
  add: (n: NewNode) => void;
  setCell: (cell: string, source: string) => void;
  onInstrumentMade: () => void;
}) {
  const { fail } = useLab();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  return (
    <div className="drawer" role="group" aria-label="Add to the bench">
      <button className="button small" autoFocus onClick={() => add({ type: "text", text: "", width: 320, height: 200 })}>Note</button>
      <button
        className="button small"
        onClick={() => {
          const cell = newId("c");
          setCell(cell, "");
          add({ type: "file", file: `cells/${cell}.py`, width: 480, height: 320, peira: { kind: "cell", cell } });
        }}
      >
        Code cell
      </button>
      <button className="button small" onClick={() => add({ type: "group", label: "", width: 620, height: 420 })}>Group</button>
      <select
        aria-label="Add a page from a book"
        value=""
        onChange={(e) => {
          const d = ctx.docs.find((x) => x.id === e.target.value);
          if (!d) return;
          const page = Number(localStorage.getItem(`peira.pos.${d.id}`)) || 1;
          add({ type: "file", file: `${d.title}.pdf`, width: 420, height: 620, peira: { kind: "page", doc: d.id, page } });
        }}
      >
        <option value="">A page from a book</option>
        {ctx.docs.filter((d) => !d.missing).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
      </select>
      <select
        aria-label="Add an instrument"
        value=""
        onChange={(e) => e.target.value && add({ type: "file", file: `instruments/${e.target.value}/index.js`, width: 460, height: 340, peira: { kind: "instrument", name: e.target.value, state: {} } })}
      >
        <option value="">An instrument</option>
        {ctx.instruments.map((i) => <option key={i.name} value={i.name}>{i.title}</option>)}
      </select>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (safeUrl(url)) add({ type: "link", url: safeUrl(url)!, width: 340, height: 120 });
        }}
      >
        <input aria-label="Address of a video or web page" placeholder="https:// video or page" value={url} onChange={(e) => setUrl(e.target.value)} />
        <button className="button small" disabled={!safeUrl(url)}>Add link</button>
      </form>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
          if (n) api.createInstrument(n).then(() => {
            onInstrumentMade();
            add({ type: "file", file: `instruments/${n}/index.js`, width: 460, height: 340, peira: { kind: "instrument", name: n, state: {} } });
          }, fail);
        }}
      >
        <input aria-label="Name of a new instrument" placeholder="Name a new instrument" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="button small" disabled={!name.trim()}>Create</button>
      </form>
    </div>
  );
}
