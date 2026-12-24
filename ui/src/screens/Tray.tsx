import { useState } from "react";
import { api } from "../api";
import { Empty, Resource } from "../components/ui";
import { capital, when } from "../lib/format";
import { useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { Placement, Trail, TrayItem } from "../types";

export function Tray() {
  useTitle("Tray");
  const { hidden } = useLab();
  const tray = useLoad(() => api.tray(), [], ["tray"]);
  const trails = useLoad(() => api.trails(), [], ["trail"]);
  return (
    <div className="page">
      <h1>Tray</h1>
      <p className="quiet intro">Pictures the Lab could not place with confidence. They wait here; nothing is thrown away.</p>
      <Resource res={tray}>
        {(items) => {
          const shown = items.filter((i) => !hidden.has(i.id));
          return shown.length ? (
            <ul className="tray">
              {shown.map((i) => (
                <Item key={i.id} item={i} trails={trails.data ?? []} onPlaced={() => tray.set(items.filter((x) => x.id !== i.id))} reload={tray.reload} />
              ))}
            </ul>
          ) : (
            <Empty title="The tray is empty"><p>Everything you kept has found its trail.</p></Empty>
          );
        }}
      </Resource>
    </div>
  );
}

function Item({ item, trails, onPlaced, reload }: { item: TrayItem; trails: Trail[]; onPlaced: () => void; reload: () => void }) {
  const { fail, say, removeSoon, refresh } = useLab();
  const [choice, setChoice] = useState(item.near?.trail ?? "");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);

  const place = (where: Placement, message: string) => {
    setBusy(true);
    api.placeTray(item.id, { ...where, caption: caption.trim() || undefined }).then(
      () => {
        say(message);
        onPlaced();
        refresh();
      },
      (e) => {
        setBusy(false);
        fail(e);
      },
    );
  };
  const g = item.guess;
  const isNew = choice === "+new";

  return (
    <li className="tray-item">
      <button className="private" aria-label="Picture, hidden until you hover or focus it">
        <img src={item.picture} alt={item.text_preview || "Screenshot waiting to be placed"} loading="lazy" />
      </button>
      <div className="tray-body">
        <p className="quiet">{capital(when(item.ts))}{item.app ? `, from ${item.app}` : ""}</p>
        <p className="reason">{item.reason}</p>
        {item.near && !g && <p className="quiet">It arrived while you were on {item.near.title}.</p>}
        {g && (
          <button className="button solid" disabled={busy} onClick={() => place({ doc: g.doc, page: g.page }, `Placed on page ${g.page}`)}>
            It's page {g.page} of {g.title}
          </button>
        )}
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (isNew && title.trim()) place({ new_trail_title: title.trim() }, `Started ${title.trim()}`);
            else if (choice && !isNew) place({ trail: choice }, `Placed in ${trails.find((t) => t.slug === choice)?.title ?? "the trail"}`);
          }}
        >
          <select aria-label="Trail to put it in" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">{g ? "Or choose a trail" : "Choose a trail"}</option>
            {trails.map((t) => <option key={t.slug} value={t.slug}>{t.title}</option>)}
            <option value="+new">A new trail</option>
          </select>
          {isNew && <input aria-label="Name of the new trail" placeholder="Name of the new trail" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />}
          <button className="button" disabled={busy || !choice || (isNew && !title.trim())}>Put it there</button>
        </form>
        <div className="row tray-foot">
          <input className="quiet-input" aria-label="Caption, optional" placeholder="Caption, if you like" value={caption} onChange={(e) => setCaption(e.target.value)} />
          <button
            className="link danger"
            onClick={() =>
              removeSoon(item.id, "Deleted", async (keepalive) => {
                await api.deleteTray(item.id, keepalive);
                reload();
              })
            }
          >
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}
