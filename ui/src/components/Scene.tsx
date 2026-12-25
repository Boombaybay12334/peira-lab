import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api";
import { isFromFrame } from "../lib/afm";
import { useLab } from "../lib/store";

export interface Credits {
  sources: string[];
  guessed: string[];
}
interface Props {
  title: string;
  credits: Credits;
  make: (a: Credits & { title: string }) => Promise<{ id: string; path: string; title: string }>;
  onClose: () => void;
}

const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

/** Turns an instrument into one page for a PEIRA article. It is made on this laptop; publishing stays with the person. */
export function SceneDialog({ title, credits, make, onClose }: Props) {
  const { fail } = useLab();
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLIFrameElement>(null);
  const [name, setName] = useState(title);
  const [sources, setSources] = useState(credits.sources.join("\n"));
  const [guessed, setGuessed] = useState(credits.guessed.join("\n"));
  const [busy, setBusy] = useState(false);
  const [scene, setScene] = useState<{ id: string; path: string } | null>(null);
  const [still, setStill] = useState("");
  const [height, setHeight] = useState(420);

  useEffect(() => {
    dialog.current!.showModal();
    dialog.current!.focus();
  }, []);

  // The page draws its own still picture, for phones that can't run it.
  useEffect(() => {
    if (!scene) return;
    const onMessage = (e: MessageEvent) => {
      const frame = preview.current?.contentWindow;
      if (!frame || e.source !== frame || !isFromFrame(e.data)) return;
      const m = e.data;
      if (m.type === "rendered") {
        if (m.height) setHeight(Math.min(1600, Math.max(160, Math.ceil(m.height))));
        window.setTimeout(() => frame.postMessage({ type: "still" }, "*"), 700);
      }
      else if (m.type === "still") {
        if (m.data) api.saveStill(scene.id, m.data).then(() => setStill("A still picture for phones, still.png, is beside it."), fail);
        else setStill("The still picture for phones couldn't be drawn. Take a screenshot of it instead.");
      } else if (m.type === "error") setStill(`The scene reported: ${m.message}`);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [scene, fail]);

  return createPortal(
    <dialog ref={dialog} tabIndex={-1} className="palette scene-dialog" data-ground={5} aria-label="Make a PEIRA scene" onClose={onClose}>
      {scene ? (
        <div>
          <h2>This is what readers will see</h2>
          <iframe ref={preview} title="The scene" sandbox="allow-scripts" src={api.sceneUrl(scene.id)} style={{ height }} />
          <p>It is on this laptop at <code>{scene.path}</code>. Nothing has been published.</p>
          <p className="quiet" role="status">{still || "Drawing a still picture for phones."}</p>
          <div className="row">
            <button className="button" onClick={() => dialog.current!.close()}>Done</button>
            <button className="link" onClick={() => { setScene(null); setStill(""); }}>Change something</button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            make({ title: name.trim(), sources: lines(sources), guessed: lines(guessed) }).then(setScene, fail).finally(() => setBusy(false));
          }}
        >
          <h2>Make a PEIRA scene</h2>
          <p className="quiet">One page that holds everything it needs, to put in an article. Readers can look, not change.</p>
          <label className="field"><span>Title</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>Sources, one on each line</span><textarea rows={4} value={sources} onChange={(e) => setSources(e.target.value)} /></label>
          <label className="field"><span>What is guessed, one on each line</span><textarea rows={3} value={guessed} onChange={(e) => setGuessed(e.target.value)} /></label>
          <div className="row">
            <button className="button solid" disabled={busy}>{busy ? "Making it" : "Make the scene"}</button>
            <button type="button" className="link" onClick={() => dialog.current!.close()}>Cancel</button>
          </div>
        </form>
      )}
    </dialog>,
    document.body,
  );
}
