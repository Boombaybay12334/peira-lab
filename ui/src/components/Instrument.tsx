import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { isFromFrame } from "../lib/afm";
import { useLab } from "../lib/store";
import { SceneDialog, type Credits } from "./Scene";
import read from "@fontsource/alegreya/files/alegreya-latin-400-normal.woff2?url";
import ui from "@fontsource/gfs-neohellenic/files/gfs-neohellenic-latin-400-normal.woff2?url";

// The frame has no network, so its letters are handed to it.
let letters: Promise<{ name: string; data: ArrayBuffer }[]> | null = null;
const fonts = () => (letters ??= Promise.all(([["GFS Neohellenic", ui], ["Alegreya", read]] as const).map(async ([name, url]) => ({ name, data: await (await fetch(url)).arrayBuffer() }))).catch(() => []));

/** The colours of the ground the instrument stands on. */
function look(el: Element) {
  const probe = document.createElement("i");
  el.append(probe);
  const out: Record<string, string> = {};
  for (const name of ["ground", "raised", "line", "text", "quiet", "amber"]) {
    probe.style.color = `var(--${name})`;
    out[name] = getComputedStyle(probe).color;
  }
  probe.remove();
  return out;
}

interface Props {
  name: string;
  state: Record<string, unknown>;
  wantsData: boolean;
  onSave: (state: Record<string, unknown>) => void;
  title: string;
  /** The person asked to turn it into a page for an article. */
  publishing: boolean;
  onPublished: () => void;
}

type Reply = { ask: unknown; answer: unknown };

/** An instrument runs in a frame with no network and no way into the Lab; all it has is its model. */
export function Instrument({ name, state, wantsData, onSave, title, publishing, onPublished }: Props) {
  const { theme, fail } = useLab();
  const frame = useRef<HTMLIFrameElement>(null);
  const loads = useRef(0);
  const [error, setError] = useState("");
  const [stopped, setStopped] = useState(false);
  const [credits, setCredits] = useState<Credits | null>(null);
  // What data.py has answered so far. An article can't run Python, so these answers travel with it.
  const replies = useRef(new Map<string, Reply>());
  const latest = useRef({ state, onSave, theme, wantsData });
  latest.current = { state, onSave, theme, wantsData };

  useEffect(() => {
    let alive = true;
    const send = (message: unknown) => alive && frame.current?.contentWindow?.postMessage(message, "*");
    const onMessage = async (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || !isFromFrame(e.data)) return;
      const m = e.data;
      if (m.type === "ready") {
        try {
          const source = await api.instrumentSource(name);
          const initial = { ...latest.current.state };
          if (latest.current.wantsData) initial.data = await api.instrumentData(name, initial);
          send({ type: "init", source, state: initial, theme: latest.current.theme, look: look(frame.current!.parentElement!), fonts: await fonts() });
        } catch (err) {
          setError((err as Error).message);
        }
      } else if (m.type === "save") {
        const next = { ...latest.current.state, ...m.changes };
        if (latest.current.wantsData) delete next.data;
        latest.current.state = next;
        latest.current.onSave(next);
      } else if (m.type === "msg") {
        api.instrumentData(name, m.content).then((reply) => {
          const key = JSON.stringify(m.content);
          replies.current.delete(key);
          replies.current.set(key, { ask: m.content, answer: reply });
          if (replies.current.size > 100) replies.current.delete(replies.current.keys().next().value!);
          send({ type: "custom", content: reply });
        }, fail);
      } else if (m.type === "credits") setCredits({ sources: m.sources, guessed: m.guessed });
      else if (m.type === "error") setError(m.message);
    };
    window.addEventListener("message", onMessage);
    return () => {
      alive = false;
      window.removeEventListener("message", onMessage);
    };
  }, [name, fail]);

  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: "theme", theme, look: look(frame.current.parentElement!) }, "*");
  }, [theme]);

  useEffect(() => {
    if (!publishing) return setCredits(null);
    frame.current?.contentWindow?.postMessage({ type: "credits", state: latest.current.state }, "*");
    // An instrument that is stuck can't say; the person still can.
    const timer = window.setTimeout(() => setCredits((c) => c ?? { sources: [], guessed: [] }), 1200);
    return () => clearTimeout(timer);
  }, [publishing]);

  if (stopped) return <p className="notice">This instrument tried to leave its frame, so it was stopped.</p>;
  return (
    <div className="instrument">
      {error && <p className="notice" role="alert">The instrument reported: {error}</p>}
      <iframe
        ref={frame}
        title={`Instrument ${name}`}
        sandbox="allow-scripts"
        src="/instrument-frame.html"
        onLoad={() => {
          // The first load is ours. A second means the frame tried to go somewhere else.
          if (++loads.current > 1) setStopped(true);
        }}
      />
      {publishing && credits && (
        <SceneDialog
          title={title}
          credits={credits}
          make={(answers) => api.makeScene(name, { ...answers, state: latest.current.state, replies: [...replies.current.values()], theme, look: look(frame.current!.parentElement!) })}
          onClose={onPublished}
        />
      )}
    </div>
  );
}
