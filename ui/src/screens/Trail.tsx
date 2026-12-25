import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { captionFiles, Moment } from "../components/Moment";
import { Bed } from "../components/Bed";
import { Trace } from "../components/Trace";
import { MomentPanel } from "../components/MomentPanel";
import { Empty, Resource } from "../components/ui";
import { capital, plural, safeUrl, sessionTitle } from "../lib/format";
import { GROUNDS, groundOf } from "../lib/ground";
import { useDrop, useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { LabEvent, TrailDetail, TrailKind } from "../types";

type Show = "everything" | "marked" | "pages" | "videos" | "code" | "your words";
const SHOW: Record<Show, (e: LabEvent) => boolean> = {
  everything: () => true,
  marked: (e) => !!e.marks?.length,
  pages: (e) => e.kind === "kept",
  videos: (e) => e.kind === "watched",
  code: (e) => e.kind === "ran" || e.kind === "broke" || e.kind === "fixed",
  "your words": (e) => (e.kind === "wrote" || !!e.caption) && !e.by?.startsWith("agent:"),
};

export function TrailScreen() {
  const { slug = "" } = useParams();
  const res = useLoad(() => api.trail(slug), [slug], ["event", "trail"]);
  useTitle(res.data?.trail.title ?? "Trail");
  return <Resource res={res}>{(data) => <TrailView key={slug} data={data} reload={res.reload} />}</Resource>;
}

function TrailView({ data, reload }: { data: TrailDetail; reload: () => void }) {
  const { trail } = data;
  const { fail, say, hidden, removeSoon } = useLab();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const openId = params.get("m");
  const trails = useLoad(() => api.trails(), [], ["trail"]);
  const [draft, setDraft] = useState<{ path: string; markdown: string } | null>(null);
  const [making, setMaking] = useState(false);
  const [line, setLine] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [shown, setShown] = useState<Show>("everything");
  const menu = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => menu.current?.removeAttribute("open");
  useEffect(() => {
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) closeMenu();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", away);
    };
  }, []);

  const events = data.sessions.flatMap((s) => s.events);
  const open = events.find((e) => e.id === openId && !hidden.has(e.id));
  const show = (id: string | null) => setParams(id ? { m: id } : {}, { replace: true });

  // Arriving from search: bring the moment into view.
  const arrived = useRef(openId);
  useEffect(() => {
    if (arrived.current) document.getElementById(`m-${arrived.current}`)?.scrollIntoView({ block: "center" });
  }, []);

  async function receive(files: File[], event?: LabEvent) {
    const captions = captionFiles(files);
    const others = files.filter((f) => !captions.includes(f));
    try {
      for (const f of captions) {
        const url = safeUrl(event?.source.url) ?? undefined;
        const r = await api.uploadCaptions(trail.slug, f, url);
        say(`Captions read: ${plural(r.cues, "line")}, ${plural(r.matched_events, "moment")} matched`);
      }
      for (const f of others) {
        if (event) {
          await api.addEventFile(event.id, f);
          say(`Added ${f.name}`);
        } else if (/\.pdf$/i.test(f.name)) {
          const r = await api.addFile(f);
          say(r.skipped.length ? r.skipped[0]!.why : `${f.name} is in your library`);
        } else say("Drop pictures onto the moment they belong to.", { ms: 6000 });
      }
    } catch (e) {
      fail(e);
    }
    reload();
  }
  const drop = useDrop((files) => void receive(files));

  const exportDraft = () => {
    setMaking(true);
    api.exportTrail(trail.slug).then(setDraft, fail).finally(() => setMaking(false));
  };
  const rename = (title: string) => {
    setRenaming(false);
    if (title.trim() && title.trim() !== trail.title) api.updateTrail(trail.slug, { title: title.trim() }).then(reload, fail);
  };

  const ground = groundOf(trail);
  const has = (k: Show) => events.some((e) => SHOW[k](e));
  const choices = (Object.keys(SHOW) as Show[]).filter((k) => k === "everything" || has(k));

  return (
    <div className={`trail${drop.over ? " over" : ""}`} {...drop.props}>
      <Bed ground={ground} className="trail-top">
        <div className="trail-title">
          {renaming ? (
            <input
              className="title-input"
              aria-label="Trail title"
              defaultValue={trail.title}
              autoFocus
              onBlur={(e) => rename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setRenaming(false);
              }}
            />
          ) : (
            <h1>{trail.title}</h1>
          )}
          <p className="quiet">{capital(trail.kind)}. {plural(events.length, "moment")} over {plural(data.sessions.length, "sitting")}.</p>
        </div>
        <div className="row trail-do">
          <button className="button" onClick={exportDraft} disabled={making || !events.length}>
            {making ? "Making the draft" : "Make a PEIRA draft"}
          </button>
          <details className="menu-wrap" ref={menu}>
            <summary className="link">Change</summary>
            <div className="menu trail-menu">
              <button onClick={() => { closeMenu(); setRenaming(true); }}>Rename</button>
              <label>
                What it is
                <select value={trail.kind} onChange={(e) => api.updateTrail(trail.slug, { kind: e.target.value as TrailKind }).then(reload, fail)}>
                  {["book", "course", "topic", "project"].map((k) => <option key={k} value={k}>{capital(k)}</option>)}
                </select>
              </label>
              <fieldset>
                <legend>Ground it lies on</legend>
                {GROUNDS.map((name, g) => (
                  <button key={name} className="swatch" data-ground={g} aria-pressed={g === ground} aria-label={name} title={name} onClick={() => api.updateTrail(trail.slug, { ground: g }).then(reload, fail)} />
                ))}
              </fieldset>
              <button
                onClick={() => {
                  closeMenu();
                  removeSoon(trail.slug, `“${trail.title}” deleted, with its ${plural(events.length, "moment")}`, async (keepalive) => {
                    await api.deleteTrail(trail.slug, keepalive);
                  });
                  navigate("/");
                }}
              >
                Delete the trail
              </button>
            </div>
          </details>
        </div>
        {!!trail.traces?.length && (
          <div className="trail-traces">
            {trail.traces.map((t) => (
              <div key={t.doc}>
                {trail.traces!.length > 1 && <p className="quiet">{t.title}</p>}
                <Trace of={t} here={t.at ?? undefined} />
              </div>
            ))}
            <p className="quiet trace-key"><i className="key-read" /> read <i className="key-likely" /> probably read <i className="key-kept" /> kept</p>
          </div>
        )}
      </Bed>

      <Bed ground={ground} deep tear={`${trail.slug}-below`} className="trail-body">
        {draft && (
          <section className="draft" aria-label="PEIRA draft">
            <p>The draft is on this laptop at <code>{draft.path}</code>. Nothing has been published.</p>
            <pre tabIndex={0}>{draft.markdown}</pre>
            <button className="link" onClick={() => setDraft(null)}>Put the preview away</button>
          </section>
        )}

        <div className="trail-tools">
          <form
            className="note-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!line.trim()) return;
              api.note(trail.slug, line.trim()).then(() => {
                setLine("");
                reload();
              }, fail);
            }}
          >
            <input aria-label="Write a line on this trail" placeholder="Write a line, if you want to" value={line} onChange={(e) => setLine(e.target.value)} />
            {line.trim() && <button className="link">Add it</button>}
          </form>
          {events.length > 8 && choices.length > 2 && (
            <div className="chips" role="group" aria-label="Show">
              {choices.map((k) => <button key={k} className="chip" aria-pressed={shown === k} onClick={() => setShown(k)}>{capital(k)}</button>)}
            </div>
          )}
        </div>

        {!events.length && (
          <Empty title="Nothing on this trail yet">
            <p>Screenshot a page on the tab, or press K while reading a book from your library.</p>
          </Empty>
        )}

        {data.sessions.map((s) => {
          const visible = s.events.filter((e) => !hidden.has(e.id) && (SHOW[shown](e) || e.id === openId));
          // A break and its fix are told as one thing.
          const broken = new Map(visible.filter((e) => e.kind === "broke").map((e) => [e.id, e]));
          const merged = new Set(visible.filter((e) => e.kind === "fixed" && e.code?.fixes && broken.has(e.code.fixes)).map((e) => e.code!.fixes!));
          if (!visible.length) return null;
          const [day, hours] = sessionTitle(s).split(/, (?=\d)/);
          return (
            <section key={s.id} className="chapter">
              <h2>{day}{hours && <><span className="sr-only">, </span><span>{hours}</span></>}</h2>
              <ol className="path">
                {visible.filter((e) => !merged.has(e.id)).map((e) => (
                  <Moment
                    key={e.id}
                    event={e}
                    broke={e.kind === "fixed" && e.code?.fixes ? broken.get(e.code.fixes) : undefined}
                    onOpen={() => show(e.id)}
                    onFiles={(files) => void receive(files, e)}
                  />
                ))}
              </ol>
            </section>
          );
        })}
      </Bed>

      {open && (
        <MomentPanel
          key={open.id}
          event={open}
          trails={trails.data ?? []}
          onClose={() => show(null)}
          onChanged={reload}
          onFiles={(files) => void receive(files, open)}
        />
      )}
    </div>
  );
}
