// One moment on the trail. Each kind has its own compact shape.
import { api } from "../api";
import { agentLabel, duration, eventLabel, isCaptionFile, momentPicture, videoLink, safeUrl, shortClock } from "../lib/format";
import { useDrop } from "../lib/hooks";
import type { LabEvent } from "../types";

export function Diff({ text }: { text: string }) {
  return (
    <pre className="code diff" aria-label="What changed">
      {text.split("\n").filter((l) => !/^(---|\+\+\+|@@)/.test(l)).map((l, i) => (
        <span key={i} className={l.startsWith("+") ? "ins" : l.startsWith("-") ? "del" : undefined}>{l || " "}</span>
      ))}
    </pre>
  );
}

const lastLine = (s: string) => s.trim().split("\n").pop() ?? "";

function Body({ e, broke }: { e: LabEvent; broke?: LabEvent }) {
  const s = e.source;
  const picture = momentPicture(e);
  const caption = e.caption ? <p className="caption">{e.caption}</p> : null;
  switch (e.kind) {
    case "read": {
      const [a, b] = s.pages ?? [s.page ?? 0, s.page ?? 0];
      return (
        <>
          <p className="read-line">
            {e.likely ? "Probably read " : ""}
            {a === b ? `${e.likely ? "page" : "Page"} ${a}` : `${e.likely ? "pages" : "Pages"} ${a} to ${b}`}
          </p>
          {caption}
        </>
      );
    }
    case "kept":
      return (
        <div className="kept">
          {picture && <img src={picture} alt="" loading="lazy" />}
          <div>
            <p className="where">{s.page ? `Page ${s.page}` : s.title || "A kept picture"}</p>
            {e.marks?.length ? (
              <ul className="marks">{e.marks.map((m, i) => <li key={i}><q>{m}</q></li>)}</ul>
            ) : (
              e.text && <p className="excerpt">{e.text}</p>
            )}
            {caption}
          </div>
        </div>
      );
    case "watched": {
      const href = videoLink(s.url, s.second);
      return (
        <div className="kept">
          {picture && <img src={picture} alt="" loading="lazy" />}
          <div>
            <p className="where">{s.title || "A video"} at {duration(s.second ?? 0)}</p>
            {e.text && <p className="excerpt">{e.text}</p>}
            {caption}
            {href && <p><a className="above" href={href} target="_blank" rel="noreferrer">Watch from {duration(s.second ?? 0)}</a></p>}
          </div>
        </div>
      );
    }
    case "wrote":
      return <p className="wrote">{e.text || e.caption}</p>;
    case "ran":
      return (
        <>
          <p className="where">Ran{e.code?.cell ? ` ${e.code.cell}` : " some code"}</p>
          <pre className="code">{e.code?.source}</pre>
          {e.code?.output && <pre className="code output">{e.code.output}</pre>}
          {caption}
        </>
      );
    case "broke":
      return (
        <>
          <p className="where">It broke</p>
          <pre className="code">{e.code?.source}</pre>
          {e.code?.error && <pre className="code error">{lastLine(e.code.error)}</pre>}
          {caption}
        </>
      );
    case "fixed":
      return (
        <>
          <p className="where">{broke ? "Broke, then fixed" : "Fixed"}</p>
          {broke?.code?.error && <pre className="code error">{lastLine(broke.code.error)}</pre>}
          {e.code?.diff ? <Diff text={e.code.diff} /> : <pre className="code">{e.code?.source}</pre>}
          {caption}
        </>
      );
  }
}

export interface MomentProps {
  event: LabEvent;
  broke?: LabEvent;
  onOpen: () => void;
  onFiles: (files: File[]) => void;
}

export function Moment({ event: e, broke, onOpen, onFiles }: MomentProps) {
  const drop = useDrop(onFiles);
  const agent = agentLabel(e.by);
  const web = e.source.type === "web" ? safeUrl(e.source.url) : null;
  const extra = (e.files ?? []).filter((f) => api.captureUrl(f) !== momentPicture(e));
  return (
    <li id={`m-${e.id}`} className={`moment moment-${e.kind}${e.likely ? " likely" : ""}${drop.over ? " over" : ""}`} {...drop.props}>
      <time dateTime={e.ts}>{shortClock(e.ts)}</time>
      <div className="moment-body">
        <button className="cover" onClick={onOpen} aria-label={`Open: ${eventLabel(e)}`} />
        <Body e={e} broke={broke} />
        {web && <p><a className="above" href={web} target="_blank" rel="noreferrer">{e.source.title || "Open the web page"}</a></p>}
        {extra.length > 0 && <p className="quiet">{extra.length === 1 ? "One file added" : `${extra.length} files added`}</p>}
        {agent && <p className="agent">{agent}</p>}
      </div>
      {drop.over && <span className="drop-hint">Drop to add it here</span>}
    </li>
  );
}

export const captionFiles = (files: File[]) => files.filter((f) => isCaptionFile(f.name));
