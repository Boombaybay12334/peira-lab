import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Resource } from "../components/ui";
import { capital, inWords, momentPicture, plural, videoLink, when } from "../lib/format";
import { useLoad, useTitle } from "../lib/hooks";
import { count, useLab } from "../lib/store";
import type { LabEvent, Trail } from "../types";

export function Home() {
  useTitle("");
  const { state, hidden } = useLab();
  const trails = useLoad(() => api.trails(), [], ["trail", "event"]);
  return (
    <div className="page home">
      <Resource res={trails}>
        {(list) => {
          const sorted = list.filter((t) => !hidden.has(t.slug)).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
          const [latest, ...rest] = sorted;
          return latest ? (
            <>
              <LeftOff trail={latest} />
              {rest.length > 0 && (
                <section className="others">
                  <h2>Your other trails</h2>
                  <ul>
                    {rest.map((t) => (
                      <li key={t.slug}>
                        <Link to={`/t/${t.slug}`}>
                          <span className="other-title">{t.title}</span>
                          <span className="quiet">{capital(t.kind)}, last {when(t.updated)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : (
            <FirstRun />
          );
        }}
      </Resource>
      <CheckIns />
      <footer className="home-notes">
        {count(state?.tray) > 0 && (
          <p><Link to="/tray">{plural(count(state!.tray), "thing")} waiting to be placed</Link></p>
        )}
        {state?.reader_ok === false && <p className="notice">{state.reader_help}</p>}
        {!!state?.skipped_today && (
          <p className="quiet">
            {plural(state.skipped_today, "screenshot")} from other apps left alone today. <Link to="/settings#apps">Which apps count</Link>
          </p>
        )}
      </footer>
    </div>
  );
}

function LeftOff({ trail }: { trail: Trail }) {
  const detail = useLoad(() => api.trail(trail.slug), [trail.slug], ["event", "trail"]);
  const { hidden } = useLab();
  const navigate = useNavigate();
  // Newest first.
  const events: LabEvent[] = (detail.data?.sessions.flatMap((s) => s.events) ?? [])
    .filter((e) => !hidden.has(e.id))
    .sort((a, b) => b.ts.localeCompare(a.ts));
  // "Where you left off" is about the reader, not about what an agent added since.
  const last = events.find((e) => !e.by?.startsWith("agent:"));
  const own = events.filter((e) => !e.by?.startsWith("agent:"));
  const pictured = own.find((e) => momentPicture(e));
  const spot = own.find((e) => (e.source.doc && e.source.page) || (e.source.type === "video" && e.source.url));
  const cover = (pictured && momentPicture(pictured)) || trail.cover || (spot?.source.doc ? api.pageImageUrl(spot.source.doc, spot.source.page!) : null);
  const video = spot?.source.type === "video" ? videoLink(spot.source.url, spot.source.second) : null;

  const carryOn = () => {
    if (spot?.source.doc) navigate(`/read/${spot.source.doc}?page=${spot.source.page}`);
    else navigate(`/t/${trail.slug}`);
  };

  return (
    <section className={`left-off${cover ? "" : " no-cover"}`} aria-labelledby="left-off">
      {cover && (
        <Link to={`/t/${trail.slug}`} className="left-off-cover" tabIndex={-1} aria-hidden="true">
          <img src={cover} alt="" />
        </Link>
      )}
      <div>
        <p className="lead-in" id="left-off">Where you left off</p>
        <h1><Link to={`/t/${trail.slug}`}>{trail.title}</Link></h1>
        {last && (
          <>
            <p className="last-words">{inWords(last)}, {when(last.ts)}.</p>
            {(last.caption || last.marks?.[0]) && (
              <blockquote>{last.marks?.[0] ?? last.caption}</blockquote>
            )}
          </>
        )}
        {detail.error && <p className="notice">{detail.error}</p>}
        <div className="row">
          {video ? (
            <a className="button solid" href={video} target="_blank" rel="noreferrer">Carry on</a>
          ) : (
            <button className="button solid" onClick={carryOn} disabled={!detail.data}>Carry on</button>
          )}
          <Link to={`/t/${trail.slug}`}>See the whole trail</Link>
        </div>
      </div>
    </section>
  );
}

function FirstRun() {
  const { state } = useLab();
  return (
    <section className="first-run">
      <h1>Read as you always do. The Lab keeps the thread.</h1>
      <ol>
        <li>
          <h2>Add your books</h2>
          <p>Point the Lab at the PDFs on this laptop. They stay where they are.</p>
          <Link className="button solid" to="/library">Add books</Link>
        </li>
        <li>
          <h2>Connect the tab</h2>
          <p>Scan one code with the tab, once. Its screenshots then come here over your own network.</p>
          <Link className="button" to="/settings#tab">{state?.tab.paired ? "Tab connected" : "Connect the tab"}</Link>
        </li>
        <li>
          <h2>Take a screenshot</h2>
          <p>On the tab or the laptop. The Lab finds the page it came from and starts your first trail.</p>
          <Link className="button" to="/settings#screenshots">Choose the screenshots folder</Link>
        </li>
      </ol>
    </section>
  );
}

function CheckIns() {
  const res = useLoad(() => api.review().catch(() => []), []);
  const { fail } = useLab();
  const [done, setDone] = useState<string[]>([]);
  const items = (res.data ?? []).filter((r) => !done.includes(r.event.id));
  if (!items.length) return null;
  return (
    <section className="checkins" aria-label="Check-ins">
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
    </section>
  );
}
