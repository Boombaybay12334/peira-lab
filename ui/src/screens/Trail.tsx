import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { captionFiles, Moment } from "../components/Moment";
import { MomentPanel } from "../components/MomentPanel";
import { Empty, Resource } from "../components/ui";
import { capital, plural, safeUrl, sessionTitle } from "../lib/format";
import { useDrop, useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { LabEvent, TrailDetail } from "../types";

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

  return (
    <div className={`page trail${drop.over ? " over" : ""}`} {...drop.props}>
      <header className="page-head">
        <div>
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
          <p className="quiet">
            {capital(trail.kind)}. {plural(events.length, "moment")} over {plural(data.sessions.length, "sitting")}.{" "}
            <button className="link" onClick={() => setRenaming(true)}>Rename</button>{" "}
            <button
              className="link"
              onClick={() => {
                removeSoon(trail.slug, `“${trail.title}” deleted, with its ${plural(events.length, "moment")}`, async (keepalive) => {
                  await api.deleteTrail(trail.slug, keepalive);
                });
                navigate("/");
              }}
            >
              Delete
            </button>
          </p>
        </div>
        <button className="button" onClick={exportDraft} disabled={making || !events.length}>
          {making ? "Making the draft" : "Make a PEIRA draft"}
        </button>
      </header>

      {draft && (
        <section className="draft" aria-label="PEIRA draft">
          <p>The draft is on this laptop at <code>{draft.path}</code>. Nothing has been published.</p>
          <pre tabIndex={0}>{draft.markdown}</pre>
          <button className="link" onClick={() => setDraft(null)}>Put the preview away</button>
        </section>
      )}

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

      {!events.length && (
        <Empty title="Nothing on this trail yet">
          <p>Screenshot a page on the tab, or press K while reading a book from your library.</p>
        </Empty>
      )}

      {data.sessions.map((s) => {
        const visible = s.events.filter((e) => !hidden.has(e.id));
        // A break and its fix are told as one thing.
        const broken = new Map(visible.filter((e) => e.kind === "broke").map((e) => [e.id, e]));
        const merged = new Set(visible.filter((e) => e.kind === "fixed" && e.code?.fixes && broken.has(e.code.fixes)).map((e) => e.code!.fixes!));
        if (!visible.length) return null;
        return (
          <section key={s.id} className="chapter">
            <h2>{sessionTitle(s)}</h2>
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
