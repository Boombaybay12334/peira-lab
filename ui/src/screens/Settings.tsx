import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "../api";
import { Resource } from "../components/ui";
import { when } from "../lib/format";
import { useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";
import type { Settings as S } from "../types";

export function Settings() {
  useTitle("Settings");
  const res = useLoad(() => api.settings(), []);
  return (
    <div className="page settings">
      <h1>Settings</h1>
      <Resource res={res}>{(s) => <Form settings={s} set={res.set} />}</Resource>
    </div>
  );
}

function Chips({ items, onChange, label, placeholder }: { items: string[]; onChange: (next: string[]) => void; label: string; placeholder: string }) {
  const [text, setText] = useState("");
  return (
    <>
      <ul className="chips" aria-label={label}>
        {items.map((item) => (
          <li key={item} className="chip">
            {item}
            <button aria-label={`Remove ${item}`} onClick={() => onChange(items.filter((i) => i !== item))}>×</button>
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const v = text.trim();
          if (v && !items.includes(v)) onChange([...items, v]);
          setText("");
        }}
      >
        <input aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
        <button className="button" disabled={!text.trim()}>Add</button>
      </form>
    </>
  );
}

function Toggle({ label, checked, onChange, help }: { label: string; checked: boolean; onChange: (v: boolean) => void; help: string }) {
  return (
    <div className="toggle">
      <label>
        <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{label}</span>
      </label>
      <p className="quiet">{help}</p>
    </div>
  );
}

const MEANING = { off: "Off.", "needs download": "The model for it has not been downloaded yet.", preparing: "Getting ready.", ready: "Ready." };

function Form({ settings, set }: { settings: S; set: (s: S) => void }) {
  const { state, fail, say, theme, setTheme, refresh } = useLab();
  const sites = useLoad(() => api.sites(), []);
  const [folder, setFolder] = useState(settings.screenshots_dir);
  const [qr, setQr] = useState<{ qr_svg: string; address: string; expires: string | number } | null>(null);
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState("");
  const [fetching, setFetching] = useState(false);
  const { hash } = useLocation();

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  const save = (change: Partial<S>) => {
    const next = { ...settings, theme, ...change };
    set(next);
    api.saveSettings(next).then(() => {
      say("Saved", { ms: 1500 });
      refresh();
    }, (e) => {
      set(settings);
      fail(e);
    });
  };

  return (
    <>
      <section id="screenshots">
        <h2>Screenshots folder</h2>
        <p className="quiet">The Lab looks only here for screenshots taken on this laptop.</p>
        <input
          aria-label="Screenshots folder"
          placeholder="Such as ~/Pictures/Screenshots"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
          onBlur={() => folder !== settings.screenshots_dir && save({ screenshots_dir: folder.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {state?.reader_ok === false && <p className="notice">{state.reader_help}</p>}
      </section>

      <section id="apps">
        <h2>Reading apps</h2>
        <p className="quiet">The tab sends a screenshot only when it was taken in one of these.</p>
        <Chips label="Reading apps" placeholder="Name of another app" items={settings.reading_apps} onChange={(reading_apps) => save({ reading_apps })} />
        <Toggle
          label="Send screenshots from every app"
          checked={settings.send_all_apps}
          onChange={(send_all_apps) => save({ send_all_apps })}
          help="Careful: this includes chats, banking and anything else you screenshot on the tab. All of it would be copied to this laptop."
        />
        {!!state?.skipped_today && <p className="quiet">Left alone today because they came from other apps: {state.skipped_today}.</p>}
      </section>

      <section id="sites">
        <h2>Sites switched on</h2>
        <p className="quiet">On these sites the browser extension notes what you read. Everywhere else it does nothing until you press the key.</p>
        <Resource res={sites}>
          {(data) => (
            <Chips
              label="Sites switched on"
              placeholder="Such as docs.pytorch.org"
              items={data.sites}
              onChange={(next) => {
                sites.set({ sites: next });
                api.setSites(next).then(sites.set, (e) => {
                  fail(e);
                  sites.reload();
                });
              }}
            />
          )}
        </Resource>
      </section>

      <section id="tab">
        <h2>The tab</h2>
        <p className="quiet">{state?.tab.paired ? `Connected${state.tab.name ? ` to ${state.tab.name}` : ""}${state.tab.last_seen ? `, last heard from ${when(state.tab.last_seen)}` : ""}.` : "Not connected yet."}</p>
        <button className="button" onClick={() => api.pairTab().then(setQr, fail)}>{qr ? "Make a new code" : "Pair the tab"}</button>
        {qr && (
          <div className="pair">
            <img alt="Pairing code for the tab" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.qr_svg)}`} />
            <ol>
              <li>Put the tab and this laptop on the same Wi-Fi.</li>
              <li>Open the Peira app on the tab and choose Scan the code.</li>
              <li>Point the tab's camera at this code. It is the key to your Lab, so don't share a picture of it.</li>
              <li className="quiet">This laptop is at {qr.address}. If the tab can't reach it, the laptop's firewall is in the way. On Arch and CachyOS: <code>sudo ufw allow from 192.168.0.0/16 to any port 4778 proto tcp</code></li>
            </ol>
          </div>
        )}
      </section>

      <section id="extension">
        <h2>Browser extension</h2>
        <p className="quiet">{state?.extension.paired ? "Connected." : "Not connected yet."}</p>
        <button className="button" onClick={() => api.pairExtension().then((r) => setCode(r.code), fail)}>Show a pairing code</button>
        {code && (
          <p role="status">
            Type this into the extension within two minutes: <strong className="code-big">{code}</strong>
          </p>
        )}
      </section>

      <section id="search">
        <h2>Searching and check-ins</h2>
        <Toggle
          label="Search by meaning"
          checked={settings.meaning_search}
          onChange={(meaning_search) => save({ meaning_search })}
          help={`Finds things said in other words. It runs on this laptop.${state?.meaning_status ? ` ${MEANING[state.meaning_status]}` : ""}`}
        />
        <Toggle label="Check-ins" checked={settings.check_ins} onChange={(check_ins) => save({ check_ins })} help="Now and then, Home asks whether you can still explain something you kept. No score is kept of you." />
        {settings.meaning_search && state?.meaning_status === "needs download" && (
          <button className="button" disabled={fetching} onClick={() => { setFetching(true); api.downloadMeaning().then(() => { say("Search by meaning is getting ready"); refresh(); }, fail).finally(() => setFetching(false)); }}>
            {fetching ? "Downloading, a minute or two" : "Download the search model, about 70 MB"}
          </button>
        )}
      </section>

      <section id="agent">
        <h2>Agent door</h2>
        <Toggle
          label="Let an agent ask"
          checked={!!settings.agent}
          onChange={(agent) => save({ agent })}
          help="A program that helps you may then ask to run code or add something to a bench. Each time, you see exactly what it wants and decide. What it adds is marked with its name."
        />
      </section>

      <section id="theme">
        <h2>Light</h2>
        <div className="chips" role="group" aria-label="Theme">
          <button className="chip" aria-pressed={theme === "dusk"} onClick={() => setTheme("dusk")}>Dusk</button>
          <button className="chip" aria-pressed={theme === "day"} onClick={() => setTheme("day")}>Day</button>
        </div>
      </section>

      <section id="backup">
        <h2>Backup</h2>
        <p className="quiet">One file with your trails, benches and pictures, kept on this laptop.</p>
        <button className="button" onClick={() => api.backup().then((r) => setBackup(r.path), fail)}>Make a backup</button>
        {backup && <p role="status">Saved to <code>{backup}</code></p>}
      </section>
    </>
  );
}
