import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { api } from "../api";
import { useLoad, typing } from "../lib/hooks";
import { count, useLab } from "../lib/store";
import { icons } from "./icons";
import { SearchBox } from "./Search";
import { Toasts } from "./ui";

/** The ground under a screen that isn't about one trail. */
const GROUND: [RegExp, number][] = [[/^\/library/, 1], [/^\/tray/, 0], [/^\/(benches|b\/)/, 5], [/^\/settings/, 3], [/^\/search/, 4]];

export function Shell({ children }: { children: ReactNode }) {
  const { state, online, theme, setTheme } = useLab();
  const [searching, setSearching] = useState(false);
  const [keys, setKeys] = useState(false);
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const waiting = count(state?.tray);
  const wide = pathname.startsWith("/read/") || pathname.startsWith("/b/");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const command = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
      if (command || (e.key === "/" && !typing(e.target) && !e.ctrlKey && !e.metaKey)) {
        e.preventDefault();
        setSearching(true);
      } else if (e.key === "?" && !typing(e.target) && !document.querySelector("dialog[open]")) setKeys(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    setSearching(false);
    if (!wide) window.scrollTo(0, 0);
  }, [pathname, wide]);

  return (
    <div className={wide ? "app app-wide" : "app"} data-ground={GROUND.find(([r]) => r.test(pathname))?.[1] ?? 3}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <header className="rail">
        <nav aria-label="Main">
          <NavLink to="/" end aria-label="Home" className="rail-home"><span className="rail-pi" aria-hidden="true">Π</span><span>Home</span></NavLink>
          <button onClick={() => setSearching(true)} aria-label="Search (Ctrl K or /)" title="Search. Press / anywhere">{icons.search}<span>Search</span></button>
          <NavLink to="/library">{icons.library}<span>Library</span></NavLink>
          <NavLink to="/tray">{icons.tray}<span>Tray</span>{waiting ? <b className="count" aria-label={`, ${waiting} waiting`}>{waiting}</b> : null}</NavLink>
          <NavLink to="/benches" className={({ isActive }) => (isActive || pathname.startsWith("/b/") ? "active" : "")}>{icons.bench}<span>Benches</span></NavLink>
          <NavLink to="/settings" className={({ isActive }) => `rail-low${isActive ? " active" : ""}`}>{icons.settings}<span>Settings</span></NavLink>
          <button className="rail-theme" onClick={() => setTheme(theme === "dusk" ? "day" : "dusk")} title={theme === "dusk" ? "Change to daylight" : "Change to dusk"}>
            {icons.light}<span>{theme === "dusk" ? "Day" : "Dusk"}</span>
          </button>
        </nav>
      </header>
      <div className="stratum">
        {!online && (
          <div className="offline" role="alert">
            The Lab isn't running. Start it with: <code>peira start</code>
            <span>Trying again by itself.</span>
          </div>
        )}
        <Asks />
        <main id="main" ref={main} tabIndex={-1}>{children}</main>
      </div>
      {searching && <SearchOverlay onClose={() => setSearching(false)} />}
      {keys && <Keys onClose={() => setKeys(false)} />}
      <Toasts />
    </div>
  );
}

const KEYS: [string, [string, string][]][] = [
  ["Anywhere", [["/", "Search everything"], ["?", "This list"]]],
  ["While reading", [["K", "Keep this page, or the lines you selected"], ["C", "Contents of the book"], ["Ctrl F", "Find words in the book"], ["N", "Night page"], ["F", "Just the page, nothing else"], ["+ and −", "Larger and smaller"]]],
  ["On a bench", [["Shift Enter", "Run the code"], ["Arrows", "Move what is selected"], ["Alt and arrows", "Resize it"], ["Ctrl Z", "Undo"]]],
  ["In your browser, with the extension", [["Alt K", "Keep the second of a video, or the page"]]],
];

function Keys({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current!.showModal();
    ref.current!.focus();
  }, []);
  return (
    <dialog ref={ref} tabIndex={-1} className="palette keys" aria-label="Keys" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <div>
        {KEYS.map(([where, list]) => (
          <section key={where}>
            <h2>{where}</h2>
            <dl>{list.map(([k, what]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>)}</dl>
          </section>
        ))}
        <button className="link" onClick={onClose}>Close</button>
      </div>
    </dialog>
  );
}

function SearchOverlay({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    d.querySelector("input")?.focus();
  }, []);
  return (
    <dialog ref={ref} className="palette" aria-label="Search" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <SearchBox onOpen={onClose} />
    </dialog>
  );
}

/** An agent may only ask. Nothing is chosen in advance and nothing has focus. */
function Asks() {
  const { fail, state } = useLab();
  const asks = useLoad(() => api.asks().catch(() => []), [state?.agent], ["ask"]);
  const [busy, setBusy] = useState(false);
  const ask = asks.data?.[0];
  // It can appear under a click or a key press meant for something else, so it only listens after a moment.
  const [armed, setArmed] = useState("");
  useEffect(() => {
    if (!ask) return;
    const t = window.setTimeout(() => setArmed(ask.id), 900);
    return () => clearTimeout(t);
  }, [ask?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ask) return null;
  const answer = (allow: boolean) => {
    setBusy(true);
    api.answerAsk(ask.id, allow)
      .then(() => {
        asks.set(asks.data!.filter((a) => a.id !== ask.id));
        if (allow) window.dispatchEvent(new Event("peira:allowed"));
      }, fail)
      .finally(() => setBusy(false));
  };
  const what = ask.what === "run_code" ? "asks to run this code" : "asks to add this to a bench";
  return (
    <section className="ask" aria-label="A request from an agent" aria-live="polite">
      <div className="ask-head">
        <p><strong>{ask.agent.replace(/^agent:/, "")}</strong> {what}. {ask.title}</p>
        <div className="row">
          <button className="plain" disabled={busy || armed !== ask.id} onClick={() => answer(true)}>Allow once</button>
          <button className="plain" disabled={busy} onClick={() => answer(false)}>No</button>
        </div>
      </div>
      <pre tabIndex={0} aria-label="Exactly what would happen">{ask.detail}</pre>
      {(ask.lines ?? 0) > 12 && <p className="quiet">{ask.lines} lines. Scroll to read all of it before you allow it.</p>}
      {asks.data!.length > 1 && <p className="quiet">{asks.data!.length - 1} more after this.</p>}
    </section>
  );
}
