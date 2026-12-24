import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { api } from "../api";
import { useLoad, typing } from "../lib/hooks";
import { count, useLab } from "../lib/store";
import { SearchBox } from "./Search";
import { Toasts } from "./ui";

export function Shell({ children }: { children: ReactNode }) {
  const { state, online, theme, setTheme } = useLab();
  const [searching, setSearching] = useState(false);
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
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    setSearching(false);
    if (!wide) window.scrollTo(0, 0);
  }, [pathname, wide]);

  return (
    <div className={wide ? "app app-wide" : "app"}>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to content</a>
      <header className="top">
        <Link to="/" className="wordmark">Peira Lab</Link>
        <nav aria-label="Main">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/library">Library</NavLink>
          <NavLink to="/tray">Tray{waiting ? <span className="count" aria-label={`, ${waiting} waiting`}>{waiting}</span> : null}</NavLink>
          <NavLink to="/benches">Benches</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <div className="top-tools">
          <button className="find" onClick={() => setSearching(true)} aria-label="Search (Ctrl K or /)">
            <span>Search</span>
            <kbd>/</kbd>
          </button>
          <button className="link theme" onClick={() => setTheme(theme === "dusk" ? "day" : "dusk")}>
            {theme === "dusk" ? "Day" : "Dusk"}
            <span className="sr-only"> theme</span>
          </button>
        </div>
      </header>
      {!online && (
        <div className="offline" role="alert">
          The Lab isn't running. Start it with: <code>peira start</code>
          <span>Trying again by itself.</span>
        </div>
      )}
      <Asks />
      <main id="main" ref={main} tabIndex={-1}>{children}</main>
      {searching && <SearchOverlay onClose={() => setSearching(false)} />}
      <Toasts />
    </div>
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
          <button className="plain" disabled={busy} onClick={() => answer(true)}>Allow once</button>
          <button className="plain" disabled={busy} onClick={() => answer(false)}>No</button>
        </div>
      </div>
      <pre tabIndex={0} aria-label="Exactly what would happen">{ask.detail}</pre>
      {asks.data!.length > 1 && <p className="quiet">{asks.data!.length - 1} more after this.</p>}
    </section>
  );
}
