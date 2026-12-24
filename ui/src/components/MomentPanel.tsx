import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { agentLabel, capital, duration, isPicturePath, momentPicture, videoLink, safeUrl, when, inWords } from "../lib/format";
import { useDrop } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { LabEvent, Trail } from "../types";
import { Diff } from "./Moment";

interface Props {
  event: LabEvent;
  trails: Trail[];
  onClose: () => void;
  onChanged: () => void;
  onFiles: (files: File[]) => void;
}

export function MomentPanel({ event: e, trails, onClose, onChanged, onFiles }: Props) {
  const { fail, say, removeSoon } = useLab();
  const ref = useRef<HTMLDialogElement>(null);
  const [caption, setCaption] = useState(e.caption ?? "");
  const [saved, setSaved] = useState(false);
  const last = useRef(e.caption ?? "");
  const draft = useRef(caption);
  draft.current = caption;
  const drop = useDrop(onFiles);

  const save = (keepalive = false) => {
    const next = draft.current;
    if (next === last.current) return;
    const before = last.current;
    last.current = next;
    api.updateEvent(e.id, { caption: next }, keepalive).then(
      () => {
        setSaved(true);
        onChanged();
      },
      (err) => {
        last.current = before;
        fail(err);
      },
    );
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    d.focus();
    const leaving = () => saveRef.current(true);
    window.addEventListener("pagehide", leaving);
    return () => {
      window.removeEventListener("pagehide", leaving);
      saveRef.current();
    };
  }, []);

  const s = e.source;
  const picture = momentPicture(e);
  const others = (e.files ?? []).filter((f) => api.captureUrl(f) !== picture);
  const video = s.type === "video" ? videoLink(s.url, s.second) : null;
  const web = s.type === "web" ? safeUrl(s.url) : null;
  const agent = agentLabel(e.by);

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={`panel${drop.over ? " over" : ""}`}
      aria-label="Moment"
      onClose={onClose}
      onClick={(ev) => ev.target === ref.current && ref.current!.close()}
      {...drop.props}
    >
      <div className="panel-in">
        <div className="panel-head">
          <div>
            <h2>{inWords(e)}</h2>
            <p className="quiet">{capital(when(e.ts))}{s.title ? `. ${s.title}` : ""}{agent ? `. ${capital(agent)}` : ""}</p>
          </div>
          <button className="link" onClick={() => ref.current!.close()}>Close</button>
        </div>
        {picture && <img className="panel-picture" src={picture} alt={s.page ? `Picture of page ${s.page}` : "Kept picture"} />}
        {others.map((f) =>
          isPicturePath(f) ? (
            <img key={f} className="panel-picture" src={api.captureUrl(f)} alt="Added picture" />
          ) : (
            <p key={f}><a href={api.captureUrl(f)} target="_blank" rel="noreferrer">{f.split("/").pop()}</a></p>
          ),
        )}
        {e.marks?.length ? <ul className="marks">{e.marks.map((m, i) => <li key={i}><q>{m}</q></li>)}</ul> : null}
        {e.text && <p className="full-text">{e.text}</p>}
        {e.code && (
          <>
            {e.code.source && <pre className="code">{e.code.source}</pre>}
            {e.code.output && <pre className="code output">{e.code.output}</pre>}
            {e.code.error && <pre className="code error">{e.code.error}</pre>}
            {e.code.diff && <Diff text={e.code.diff} />}
          </>
        )}
        <label className="field">
          <span>Caption, if you like</span>
          <textarea
            rows={2}
            value={caption}
            onChange={(ev) => {
              setCaption(ev.target.value);
              setSaved(false);
            }}
            onBlur={() => save()}
          />
          <span className="quiet saved" role="status">{saved ? "Saved" : ""}</span>
        </label>
        <div className="row panel-actions">
          {s.doc && s.page ? <Link className="button" to={`/read/${s.doc}?page=${s.page}`}>Open the page</Link> : null}
          {video && <a className="button" href={video} target="_blank" rel="noreferrer">Watch from {duration(s.second ?? 0)}</a>}
          {web && <a className="button" href={web} target="_blank" rel="noreferrer">Open the web page</a>}
          <label className="move">
            Move to another trail
            <select
              value=""
              onChange={(ev) => {
                const to = trails.find((t) => t.slug === ev.target.value);
                if (!to) return;
                api.updateEvent(e.id, { trail: to.slug }).then(() => {
                  say(`Moved to ${to.title}`);
                  onChanged();
                  ref.current?.close();
                }, fail);
              }}
            >
              <option value="">Choose</option>
              {trails.filter((t) => t.slug !== e.trail).map((t) => <option key={t.slug} value={t.slug}>{t.title}</option>)}
            </select>
          </label>
          <button
            className="link danger"
            onClick={() => {
              draft.current = last.current;
              removeSoon(e.id, "Deleted", async (keepalive) => {
                await api.deleteEvent(e.id, keepalive);
                onChanged();
              });
              onClose();
            }}
          >
            Delete
          </button>
        </div>
        <p className="quiet">Drop a picture, a PDF or a captions file here to keep it with this moment.</p>
      </div>
    </dialog>
  );
}
