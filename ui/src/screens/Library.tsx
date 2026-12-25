import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { Trace } from "../components/Trace";
import { Empty, Resource } from "../components/ui";
import { dayName, plural } from "../lib/format";
import { useDrop, useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { AddResult, Doc } from "../types";

export function Library() {
  useTitle("Library");
  const { fail, hidden } = useLab();
  const docs = useLoad(() => api.library(), [], ["library", "progress"]);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState<AddResult["skipped"]>([]);
  const picker = useRef<HTMLInputElement>(null);

  async function add(jobs: (() => Promise<AddResult>)[]) {
    setBusy(true);
    setSkipped([]);
    try {
      for (const job of jobs) {
        const r = await job();
        setSkipped((s) => [...s, ...r.skipped]);
      }
      setPath("");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
      docs.reload();
    }
  }
  const addFiles = (files: File[]) => void add(files.map((f) => () => api.addFile(f)));
  const drop = useDrop(addFiles);

  return (
    <div className={`page page-broad${drop.over ? " over" : ""}`} {...drop.props}>
      <h1>Library</h1>
      <form
        className="row add"
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) void add([() => api.addPath(path.trim())]);
        }}
      >
        <input aria-label="Path of a book or folder on this laptop" placeholder="Path of a book or a folder, such as ~/Books" value={path} onChange={(e) => setPath(e.target.value)} />
        <button className="button" disabled={busy || !path.trim()}>{busy ? "Adding" : "Add"}</button>
        <button type="button" className="link" onClick={() => picker.current!.click()}>Choose a file</button>
        <input ref={picker} type="file" accept=".pdf,application/pdf" multiple hidden onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </form>
      <p className="quiet">Books added by path are read where they are. You can also drop files onto this page; those are copied into the Lab.</p>
      {skipped.length > 0 && (
        <ul className="notice" role="status">
          {skipped.map((s, i) => <li key={i}>Not added: {s.path}. {s.why}</li>)}
        </ul>
      )}
      <Resource res={docs}>
        {(list) => {
          // What was read last comes first; the rest by name.
          const shown = list.filter((d) => !hidden.has(d.id)).sort((a, b) => (Date.parse(b.last ?? "") || 0) - (Date.parse(a.last ?? "") || 0) || a.title.localeCompare(b.title));
          return shown.length ? (
            <ul className="shelf">
              {shown.map((d) => <Book key={d.id} doc={d} reload={docs.reload} />)}
            </ul>
          ) : (
            <Empty title="No books yet"><p>Add one above, or drop a PDF anywhere on this page.</p></Empty>
          );
        }}
      </Resource>
    </div>
  );
}

function Book({ doc: d, reload }: { doc: Doc; reload: () => void }) {
  const { fail, removeSoon } = useLab();
  const [renaming, setRenaming] = useState(false);
  const pct = Math.round((d.progress <= 1 ? d.progress * 100 : d.progress));
  const rename = (title: string) => {
    setRenaming(false);
    if (title.trim() && title.trim() !== d.title) api.renameDoc(d.id, title.trim()).then(reload, fail);
  };
  const cover = d.missing ? <span className="cover-blank">File not found</span> : <img src={api.pageImageUrl(d.id, 1, 360)} alt="" loading="lazy" />;
  return (
    <li className={d.missing ? "book missing" : "book"}>
      {d.missing ? <div className="book-cover">{cover}</div> : <Link className="book-cover" to={`/read/${d.id}`} aria-label={`Read ${d.title}`}>{cover}</Link>}
      {d.trace && !d.missing && <Trace of={d.trace} />}
      {renaming ? (
        <input
          aria-label="Book title"
          defaultValue={d.title}
          autoFocus
          onBlur={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <h2>{d.title}</h2>
      )}
      <p className="quiet">{plural(d.pages, "page")}{d.last ? `, last read ${dayName(d.last)}` : ""}</p>
      {!d.ready && !d.missing && (
        <p className="quiet">
          <progress max={100} value={pct} aria-label={`Reading in ${d.title}`} />
          Being read in, {pct}%. You can already open it.
        </p>
      )}
      {d.missing && <p className="notice">The original has moved or been deleted. Put it back, or add it again from where it is now. Your trail is safe.</p>}
      <p className="row book-actions">
        <button className="link" onClick={() => setRenaming(true)}>Rename</button>
        {d.trail && <Link to={`/t/${d.trail}`}>Trail</Link>}
        <button
          className="link"
          onClick={() =>
            removeSoon(d.id, "Removed from the library. The original file is untouched.", async (keepalive) => {
              await api.forgetDoc(d.id, keepalive);
              reload();
            })
          }
        >
          Forget
        </button>
      </p>
    </li>
  );
}
