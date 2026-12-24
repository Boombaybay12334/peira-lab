import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { momentPicture, when } from "../lib/format";
import { snippetParts } from "../lib/snippet";
import type { SearchResult } from "../types";

type Since = "any" | "week" | "month";
const SINCE: [Since, string][] = [["any", "Any time"], ["week", "This week"], ["month", "This month"]];

export function sinceDate(s: Since, now = new Date()): string | undefined {
  if (s === "any") return undefined;
  const d = new Date(now.getFullYear(), now.getMonth(), s === "month" ? 1 : now.getDate() - ((now.getDay() + 6) % 7));
  return d.toISOString();
}

const target = (r: SearchResult) =>
  r.type === "page" || !r.event
    ? `/read/${r.doc}?page=${r.page ?? 1}`
    : `/t/${r.trail ?? r.event.trail}?m=${r.event.id}`;

export function SearchBox({ onOpen, page = false }: { onOpen?: () => void; page?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(page ? params.get("q") ?? "" : "");
  const [since, setSince] = useState<Since>("any");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const navigate = useNavigate();

  useEffect(() => {
    const words = q.trim();
    if (!words) {
      setResults(null);
      setError("");
      return;
    }
    const abort = new AbortController();
    const t = window.setTimeout(() => {
      if (page) setParams({ q: words }, { replace: true });
      api.search(words, { since: sinceDate(since), limit: 30 }, abort.signal).then(
        (a) => {
          setResults(a.results);
          setActive(0);
          setError("");
        },
        (e: Error) => e.name !== "AbortError" && setError(e.message),
      );
    }, 150);
    return () => {
      clearTimeout(t);
      abort.abort();
    };
  }, [q, since, page, setParams]);

  useEffect(() => {
    document.getElementById(`hit-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const open = (r: SearchResult) => {
    onOpen?.();
    navigate(target(r));
  };
  const hits = results ?? [];

  return (
    <div className="search">
      <input
        type="search"
        className="search-input"
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="hits"
        aria-activedescendant={hits.length ? `hit-${active}` : undefined}
        aria-label="Search everything you have kept and read"
        placeholder="Words you remember"
        value={q}
        autoFocus
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((a) => (hits.length ? (a + step + hits.length) % hits.length : 0));
          } else if (e.key === "Enter" && hits[active]) {
            e.preventDefault();
            open(hits[active]!);
          }
        }}
      />
      <div className="chips" role="group" aria-label="When">
        {SINCE.map(([value, label]) => (
          <button key={value} className="chip" aria-pressed={since === value} onClick={() => setSince(value)}>{label}</button>
        ))}
      </div>
      {error && <p className="notice">{error}</p>}
      {!q.trim() && <p className="quiet search-hint">Search looks through what you kept, the words in it, your captions and your books.</p>}
      {results && !results.length && !error && <p className="quiet search-hint">Nothing matches. Try fewer words, or a longer stretch of time.</p>}
      <ul id="hits" role="listbox" aria-label="Results" className="hits">
        {hits.map((r, i) => {
          const picture = r.event ? momentPicture(r.event) : r.doc ? api.pageImageUrl(r.doc, r.page ?? 1, 160) : null;
          const page = r.page ?? r.event?.source.page;
          return (
            <li key={`${r.event?.id ?? r.doc}-${r.page}-${i}`} id={`hit-${i}`} role="option" aria-selected={i === active} onClick={() => open(r)} onMouseMove={() => setActive(i)}>
              {picture ? <img src={picture} alt="" loading="lazy" /> : <span className="hit-blank" />}
              <div>
                <p className="snippet">
                  {snippetParts(r.snippet_html).map((p, j) => (p.mark ? <mark key={j}>{p.text}</mark> : p.text))}
                </p>
                <p className="quiet">
                  {r.title}
                  {page ? `, page ${page}` : ""}
                  {r.event ? `. ${when(r.event.ts)}` : ". In the book"}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
