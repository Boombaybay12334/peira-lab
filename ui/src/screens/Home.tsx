import { useState, type PointerEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Bed } from "../components/Bed";
import { Trace } from "../components/Trace";
import { Resource } from "../components/ui";
import { capital, clock, dayName, duration, momentPicture, plural, videoLink } from "../lib/format";
import { groundOf } from "../lib/ground";
import { useLoad, useTitle } from "../lib/hooks";
import { count, useLab } from "../lib/store";
import type { LabEvent, Trail } from "../types";

/** Home is a cut through what you have been reading: the newest on top, older trails further down. */
export function Home() {
  useTitle("");
  const { state, hidden } = useLab();
  const trails = useLoad(() => api.trails(), [], ["trail", "event"]);
  const recent = useLoad(() => api.recent(12).catch(() => []), [], ["event"]);
  return (
    <Resource res={trails}>
      {(list) => {
        const sorted = list.filter((t) => !hidden.has(t.slug)).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
        const [latest, ...rest] = sorted;
        if (!latest) return <FirstRun />;
        const top = latest.spot;
        const finds = (recent.data ?? []).filter((e) => e.id !== latest.said?.id && !(top?.doc && e.source.doc === top.doc && e.source.page === top.page)).filter((e) => !hidden.has(e.id) && !hidden.has(e.trail) && (momentPicture(e) || e.source.doc || e.marks?.length || e.text));
        return (
          <div className="cut">
            <LeftOff trail={latest} />
            <CheckIns />
            {finds.length > 2 && <Lately finds={finds.slice(0, 5)} />}
            {rest.map((t) => <Layer key={t.slug} trail={t} />)}
            <Bed ground={3} tear="below" className="below">
              <NewTrail />
              <div className="home-notes">
                {count(state?.tray) > 0 && <p><Link to="/tray">{plural(count(state!.tray), "thing")} waiting to be placed</Link></p>}
                {state?.reader_ok === false && <p className="notice">{state.reader_help}</p>}
                {!!state?.skipped_today && (
                  <p className="quiet">
                    {plural(state.skipped_today, "screenshot")} from other apps left alone today. <Link to="/settings#apps">Which apps count</Link>
                  </p>
                )}
              </div>
            </Bed>
          </div>
        );
      }}
    </Resource>
  );
}

/** "today at 9:41", "Tuesday at 21:05", "3 November". */
const lastTime = (ts: string) => {
  const day = dayName(ts);
  return /\d/.test(day) ? `on ${day}` : `${/day$/.test(day) && !/^(today|yesterday)$/.test(day) ? "on " : ""}${day} at ${clock(ts)}`;
};

function LeftOff({ trail: t }: { trail: Trail }) {
  const navigate = useNavigate();
  const s = t.spot;
  const page = s?.doc && s.page ? s.page : null;
  const video = s?.type === "video" ? videoLink(s.url, s.second) : null;
  const picture = page ? api.pageImageUrl(s!.doc!, page, 1000) : t.cover;
  const where = page ? ` on page ${page}` : video ? ` at ${duration(s!.second ?? 0)}` : "";
  // PEIRA's lamp: a little light where the pointer is.
  const lamp = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--lx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--ly", `${e.clientY - r.top}px`);
  };
  return (
    <Bed ground={groundOf(t)} className={`left-off${picture ? "" : " no-cover"}${video ? " left-off-video" : ""}`} onPointerMove={lamp} aria-labelledby="left-off">
      <div className="left-off-words">
        <h1 id="left-off"><Link to={`/t/${t.slug}`}>{t.title}</Link></h1>
        <p className="last-words">You left off{where}, {lastTime(t.updated)}.</p>
        {t.said && (
          <blockquote className={t.said.mark ? "marked" : undefined}>
            <Link to={`/t/${t.slug}?m=${t.said.id}`}>{t.said.text}</Link>
          </blockquote>
        )}
        <div className="row">
          {video ? (
            <a className="button solid" href={video} target="_blank" rel="noreferrer">Carry on</a>
          ) : (
            <button className="button solid" onClick={() => navigate(page ? `/read/${s!.doc}?page=${page}` : `/t/${t.slug}`)}>Carry on</button>
          )}
          <Link to={`/t/${t.slug}`}>See the whole trail</Link>
        </div>
        {t.traces?.slice(0, 2).map((x) => <Trace key={x.doc} of={x} here={x.doc === s?.doc && page ? page : undefined} />)}
      </div>
      {picture && (
        <Link className="buried" to={page ? `/read/${s!.doc}?page=${page}` : `/t/${t.slug}`} tabIndex={-1} aria-hidden="true">
          <img src={picture} alt="" />
        </Link>
      )}
    </Bed>
  );
}

function Lately({ finds }: { finds: (LabEvent & { trail_title: string })[] }) {
  return (
    <Bed ground={0} tear="lately" className="lately">
      <h2>What you kept lately</h2>
      <ul>
        {finds.map((e) => {
          const s = e.source;
          const picture = momentPicture(e) ?? (s.doc && s.page ? api.pageImageUrl(s.doc, s.page, 500) : null);
          const words = e.marks?.[0] ?? e.caption ?? (e.kind === "wrote" ? e.text : "");
          return (
            <li key={e.id}>
              <Link to={`/t/${e.trail}?m=${e.id}`}>
                {picture ? <img src={picture} alt="" loading="lazy" className={e.kind === "watched" ? "wide" : undefined} /> : <span className="scrap">{(words || e.text || "").slice(0, 170)}</span>}
                {picture && words && <span className={e.marks?.length ? "find-words marked" : "find-words"}>{words.slice(0, 150)}</span>}
                <span className="quiet">{e.trail_title}{s.page ? `, page ${s.page}` : ""}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Bed>
  );
}

function Layer({ trail: t }: { trail: Trail }) {
  const navigate = useNavigate();
  return (
    <Bed ground={groundOf(t)} tear={t.slug} className="layer" onClick={() => navigate(`/t/${t.slug}`)}>
      <div>
        <h2><Link to={`/t/${t.slug}`} onClick={(e) => e.stopPropagation()}>{t.title}</Link></h2>
        <p className="quiet">{capital(t.kind)}, last touched {lastTime(t.updated)}</p>
      </div>
      <div className="layer-side">
        {t.traces?.length ? t.traces.slice(0, 2).map((x) => <Trace key={x.doc} of={x} />)
          : t.said ? <p className={t.said.mark ? "layer-said marked" : "layer-said"}><span>{t.said.text.slice(0, 150)}</span></p> : null}
      </div>
    </Bed>
  );
}

function NewTrail() {
  const { fail } = useLab();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  return (
    <form
      className="new-trail"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) api.createTrail(title.trim(), "topic").then((t) => navigate(`/t/${t.slug}`), fail);
      }}
    >
      <label htmlFor="new-trail">Trails start by themselves when you keep something. You can also start one by hand.</label>
      <div className="row">
        <input id="new-trail" placeholder="Name of a new trail" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="button" disabled={!title.trim()}>Start it</button>
      </div>
    </form>
  );
}

function FirstRun() {
  const { state } = useLab();
  return (
    <div className="cut first-run">
      <Bed ground={0} className="first-top">
        <h1>Read as you always do. The Lab keeps the thread.</h1>
      </Bed>
      <Bed ground={1} tear="first" className="first-step">
        <b aria-hidden="true">1</b>
        <div>
          <h2>Add your books</h2>
          <p>Point the Lab at the PDFs on this laptop. They stay where they are.</p>
          <Link className="button solid" to="/library">Add books</Link>
        </div>
      </Bed>
      <Bed ground={2} tear="second" className="first-step">
        <b aria-hidden="true">2</b>
        <div>
          <h2>Connect the tab</h2>
          <p>Scan one code with the tab, once. Its screenshots then come here over your own network.</p>
          <Link className="button" to="/settings#tab">{state?.tab.paired ? "Tab connected" : "Connect the tab"}</Link>
        </div>
      </Bed>
      <Bed ground={3} tear="third" className="first-step first-last">
        <b aria-hidden="true">3</b>
        <div>
          <h2>Take a screenshot</h2>
          <p>On the tab or the laptop. The Lab finds the page it came from and starts your first trail.</p>
          <Link className="button" to="/settings#screenshots">Choose the screenshots folder</Link>
        </div>
      </Bed>
    </div>
  );
}

function CheckIns() {
  const res = useLoad(() => api.review().catch(() => []), []);
  const { fail } = useLab();
  const [done, setDone] = useState<string[]>([]);
  const items = (res.data ?? []).filter((r) => !done.includes(r.event.id));
  if (!items.length) return null;
  return (
    <Bed ground={4} tear="checkins" className="checkins" aria-label="Check-ins">
      <h2>Can you still explain this?</h2>
      <ul>
        {items.map((r) => (
          <li key={r.event.id}>
            <p><Link to={`/t/${r.event.trail}?m=${r.event.id}`}>{r.prompt}</Link></p>
            <div className="row">
              {([["yes", "Yes"], ["not_yet", "Not yet"], ["later", "Later"]] as const).map(([answer, label]) => (
                <button key={answer} className="chip" onClick={() => api.answerReview(r.event.id, answer).then(() => setDone((d) => [...d, r.event.id]), fail)}>{label}</button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Bed>
  );
}

