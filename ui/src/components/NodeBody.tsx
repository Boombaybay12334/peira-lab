import { api } from "../api";
import { Link } from "react-router-dom";
import { safeUrl } from "../lib/format";
import { Markdown } from "../lib/markdown";
import type { CanvasNode, Doc, InstrumentInfo, RunOutput } from "../types";
import { CodeCell } from "./CodeCell";
import { Instrument } from "./Instrument";

export interface NodeContext {
  slug: string;
  docs: Doc[];
  instruments: InstrumentInfo[];
  cells: Record<string, string>;
  outputs: Record<string, RunOutput>;
  setCell: (cell: string, source: string) => void;
  runCell: (nodeId: string, cell: string) => void;
  update: (id: string, change: Partial<CanvasNode>) => void;
  /** The instrument being made into a scene. */
  publishing: string | null;
  setPublishing: (id: string | null) => void;
  editing: string | null;
  setEditing: (id: string | null) => void;
}

export function nodeTitle(n: CanvasNode, ctx: Pick<NodeContext, "docs" | "instruments"> & { cells?: Record<string, string> }): string {
  const p = n.peira;
  if (p?.kind === "page") return `${ctx.docs.find((d) => d.id === p.doc)?.title ?? "Book"}, page ${p.page}`;
  if (p?.kind === "cell") {
    // A cell is known by its first words, not by a number.
    const first = ctx.cells?.[p.cell ?? ""]?.split("\n").find((l) => l.trim())?.trim().replace(/^#+\s*/, "");
    return first ? first.slice(0, 60) : "Code";
  }
  if (p?.kind === "instrument") return ctx.instruments.find((i) => i.name === p.name)?.title ?? p.name ?? "Instrument";
  if (n.type === "link") return "Link";
  if (n.type === "group") return n.label || "Group";
  if (n.type === "file") return n.file?.split("/").pop() ?? "File";
  return "Note";
}

export function NodeBody({ node: n, ctx }: { node: CanvasNode; ctx: NodeContext }) {
  const p = n.peira;
  if (p?.kind === "cell" && p.cell) {
    return <CodeCell source={ctx.cells[p.cell] ?? ""} output={ctx.outputs[p.cell] ?? {}} onChange={(s) => ctx.setCell(p.cell!, s)} onRun={() => ctx.runCell(n.id, p.cell!)} />;
  }
  if (p?.kind === "instrument" && p.name) {
    const info = ctx.instruments.find((i) => i.name === p.name);
    // A new key when its files are saved: the frame starts again, with everything that was set still set.
    return <Instrument key={`${p.name}:${info?.changed ?? 0}`} name={p.name} title={nodeTitle(n, ctx)} publishing={ctx.publishing === n.id} onPublished={() => ctx.setPublishing(null)} state={{ bench: ctx.slug, ...p.state }} wantsData={!!info?.data} onSave={({ bench: _bench, ...state }) => ctx.update(n.id, { peira: { ...p, state } })} />;
  }
  if (p?.kind === "page" && p.doc) {
    const total = ctx.docs.find((d) => d.id === p.doc)?.pages ?? p.page ?? 1;
    const page = p.page ?? 1;
    const turn = (d: number) => ctx.update(n.id, { peira: { ...p, page: Math.min(total, Math.max(1, page + d)) } });
    return (
      <div className="page-node">
        <div className="page-node-picture"><img src={api.pageImageUrl(p.doc, page, 900)} alt={`Page ${page}`} draggable={false} /></div>
        <div className="cell-bar">
          <button className="tool" aria-label="Previous page" onClick={() => turn(-1)} disabled={page <= 1}>‹</button>
          <span>Page {page} of {total}</span>
          <button className="tool" aria-label="Next page" onClick={() => turn(1)} disabled={page >= total}>›</button>
          <Link to={`/read/${p.doc}?page=${page}`}>Open in the reader</Link>
        </div>
      </div>
    );
  }
  if (n.type === "link") {
    const url = safeUrl(n.url);
    return (
      <div className="pad">
        {url ? <a href={url} target="_blank" rel="noreferrer">{n.url}</a> : <span className="quiet">{n.url || "No address"}</span>}
      </div>
    );
  }
  if (n.type === "text") {
    return ctx.editing === n.id ? (
      <textarea className="note-edit" aria-label="Note text" autoFocus value={n.text ?? ""} onChange={(e) => ctx.update(n.id, { text: e.target.value })} onBlur={() => ctx.setEditing(null)} onKeyDown={(e) => e.key === "Escape" && ctx.setEditing(null)} />
    ) : (
      <div className="pad" onDoubleClick={() => ctx.setEditing(n.id)}>
        {n.text?.trim() ? <Markdown text={n.text} /> : <button className="link" onClick={() => ctx.setEditing(n.id)}>Write something</button>}
      </div>
    );
  }
  if (n.type === "file") return <div className="pad quiet">{n.file}</div>;
  return null;
}
