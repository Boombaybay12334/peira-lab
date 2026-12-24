import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { Empty, Resource } from "../components/ui";
import { when } from "../lib/format";
import { useLoad, useTitle } from "../lib/hooks";
import { useLab } from "../lib/store";

export function Benches() {
  useTitle("Benches");
  const { fail } = useLab();
  const list = useLoad(() => api.benches(), []);
  const [title, setTitle] = useState("");
  const navigate = useNavigate();
  return (
    <div className="page">
      <h1>Benches</h1>
      <p className="quiet intro">A bench is a wide surface where a page, your code and your notes sit side by side.</p>
      <form
        className="row add"
        onSubmit={(e) => {
          e.preventDefault();
          api.createBench(title.trim() || "Untitled bench").then((b) => navigate(`/b/${b.slug}`), fail);
        }}
      >
        <input aria-label="Name of a new bench, optional" placeholder="Name, if you like" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="button">New bench</button>
      </form>
      <Resource res={list}>
        {(benches) =>
          benches.length ? (
            <ul className="plain-list">
              {benches.map((b) => (
                <li key={b.slug}>
                  <Link to={`/b/${b.slug}`}>
                    <span className="other-title">{b.title}</span>
                    <span className="quiet">Last used {when(b.updated)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No benches yet"><p>Make one above, or choose "Put beside code" while reading.</p></Empty>
          )
        }
      </Resource>
    </div>
  );
}
