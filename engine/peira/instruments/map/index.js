// Places and routes on a plain sheet. Click the sheet to add a place; every line can carry its source, and says when it has none.
const css = `svg{width:100%;display:block;background:#bf9063;border-radius:4px;touch-action:none}textarea{width:100%;box-sizing:border-box;min-height:120px;font:14px ui-monospace,monospace;background:transparent;color:inherit;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px}
label{display:block;margin:10px 0 4px}p{margin:6px 0}button{font:inherit;color:inherit;background:none;border:1px solid currentColor;border-radius:4px;padding:4px 10px;margin-right:6px}`;
export function parse(t) {
  const places = new Map(), moves = [], problems = [];
  t.split("\n").forEach((raw, i) => {
    const line = raw.trim(); if (!line || line.startsWith("#")) return; const [body, src] = line.split(/\s*\|\s*/), source = src || null;
    let m = body.match(/^(.+?)\s*@\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)$/); if (m) { places.set(m[1], { name: m[1], x: +m[2], y: +m[3], source }); return; }
    m = body.match(/^(.+?)\s*->\s*(.+?)(?:\s*:\s*(.+))?$/); if (m) { moves.push({ from: m[1], to: m[2], label: m[3] ?? "", source, line: i + 1 }); return; }
    problems.push(`Line ${i + 1} isn't a place or a movement.`);
  });
  for (const v of moves) for (const e of [v.from, v.to]) if (!places.has(e)) problems.push(`Line ${v.line}: “${e}” has no place on the map yet.`);
  return { places: [...places.values()], moves: moves.filter((v) => places.has(v.from) && places.has(v.to)), at: places, problems: [...new Set(problems)] };
}
const NS = "http://www.w3.org/2000/svg", S = (n, a, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t !== undefined) e.textContent = t; return e; };
export default {
  credits(state) {
    const { places, moves } = parse(state.text ?? ""), all = [...places, ...moves.map((m) => ({ name: m.label ? `${m.from} to ${m.to} (${m.label})` : `${m.from} to ${m.to}`, source: m.source }))];
    return { sources: [...new Set(all.map((q) => q.source).filter(Boolean))], guessed: all.filter((q) => !q.source).map((q) => q.name) };
  },
  render({ model, el }) {
    const st = document.createElement("style"); st.textContent = css; const v = S("svg", { viewBox: "0 0 1000 640", role: "img", "aria-label": "Map of places and movements" }), l = document.createElement("label"); l.textContent = "Places and movements";
    const t = document.createElement("textarea"); t.setAttribute("aria-label", l.textContent); t.value = model.get("text") ?? "# Name @ across, down | source\n# From -> To : what moved | source\n"; const info = document.createElement("div"); info.setAttribute("aria-live", "polite"); let n = 1;
    const draw = () => {
      const { places, moves, at, problems } = parse(t.value); v.replaceChildren(); const d = S("defs", {}), mk = S("marker", { id: "a", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto" }); mk.append(S("path", { d: "M0 0L10 5L0 10z", fill: "#2a1b12" })); d.append(mk); v.append(d);
      for (const m of moves) { const a = at.get(m.from), b = at.get(m.to), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, cx = (a.x + b.x) / 2 - (dy / L) * L * 0.12, cy = (a.y + b.y) / 2 + (dx / L) * L * 0.12, ex = b.x - (dx / L) * 14, ey = b.y - (dy / L) * 14; const p = S("path", { d: `M${a.x} ${a.y}Q${cx} ${cy} ${ex} ${ey}`, fill: "none", stroke: "#2a1b12", "stroke-width": 4, "marker-end": "url(#a)", ...(m.source ? {} : { "stroke-dasharray": "10 8" }) }); p.append(S("title", {}, `${m.label || `${m.from} to ${m.to}`}. ${m.source ?? "No source yet"}`)); v.append(p); if (m.label) v.append(S("text", { x: cx, y: cy - 6, "text-anchor": "middle", fill: "#1b100b", "font-size": 22, "paint-order": "stroke", stroke: "#bf9063", "stroke-width": 6 }, m.label)); }
      for (const p of places) { const g = S("g", {}); g.append(S("circle", { cx: p.x, cy: p.y, r: 9, fill: p.source ? "#1b100b" : "#bf9063", stroke: "#1b100b", "stroke-width": 3 }), S("text", { x: p.x + 16, y: p.y + 8, fill: "#1b100b", "font-size": 24, "paint-order": "stroke", stroke: "#bf9063", "stroke-width": 6 }, p.name), S("title", {}, p.source ?? "No source yet")); v.append(g); }
      const un = [...places, ...moves].filter((q) => !q.source).length; info.replaceChildren(); for (const s of [...(model.get("published") ? [] : problems), ...(un ? [model.get("published") ? "Hollow places and dashed lines have no source." : `${un} without a source. They are drawn hollow or dashed.`] : [])]) { const p = document.createElement("p"); p.textContent = s; info.append(p); }
    };
    if (model.get("published")) { el.append(st, v, info); return draw(); }
    const save = () => { model.set("text", t.value); model.save_changes(); draw(); }; t.oninput = save;
    v.onclick = (e) => { const r = v.getBoundingClientRect(), x = Math.round(((e.clientX - r.left) / r.width) * 1000), y = Math.round(((e.clientY - r.top) / r.height) * 640), have = parse(t.value).at; while (have.has(`Place ${n}`)) n++; t.value = t.value.replace(/\n*$/, "\n") + `Place ${n} @ ${x}, ${y}\n`; save(); };
    el.append(st, v, info, l, t); draw();
  },
};
