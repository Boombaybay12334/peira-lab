// Two results for the same items. Resamples the items 4,000 times to see how often the difference would survive.
// With a third column (a group, such as patient or book chapter) whole groups are resampled, because items in one group resemble each other.
const css = `textarea{width:100%;box-sizing:border-box;min-height:90px;font:14px ui-monospace,monospace;background:transparent;color:inherit;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:8px 2px}
label{display:block;margin:0 0 4px}.v{font-size:23px;line-height:1.25;margin:12px 0 4px}p{margin:4px 0}svg{width:100%;overflow:visible}text{font-size:14px;fill:currentColor}`;
export function parse(t) {
  const rows = []; let skipped = 0;
  for (const line of t.split("\n")) { if (!line.trim()) continue; const c = line.trim().split(/[,;\t]|\s+/).filter(Boolean), a = Number(c[0]), b = Number(c[1]); if (c.length >= 2 && Number.isFinite(a) && Number.isFinite(b)) rows.push({ a, b, g: c[2] ?? null }); else skipped++; }
  return { rows, skipped };
}
export function test(rows, times = 4000, seed = 1) {
  let s = seed; const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const grouped = rows.every((r) => r.g !== null), m = new Map(); rows.forEach((r, i) => { const k = grouped ? r.g : i, q = m.get(k) ?? { d: 0, n: 0 }; q.d += r.b - r.a; q.n++; m.set(k, q); });
  const gs = [...m.values()], diff = rows.reduce((x, r) => x + r.b - r.a, 0) / rows.length, out = [];
  for (let i = 0; i < times; i++) { let d = 0, n = 0; for (let j = 0; j < gs.length; j++) { const q = gs[Math.floor(rnd() * gs.length)]; d += q.d; n += q.n; } out.push(d / n); }
  out.sort((x, y) => x - y); const lo = out[Math.floor(times * 0.025)], hi = out[Math.ceil(times * 0.975) - 1];
  return { diff, lo, hi, n: rows.length, groups: gs.length, grouped, verdict: gs.length < 10 ? "few" : lo > 0 ? "better" : hi < 0 ? "worse" : "unclear" };
}
const say = { better: "The second one is better, and that is unlikely to be luck.", worse: "The second one is worse, and that is unlikely to be luck.", unclear: "Can't tell. The difference could be luck.", few: "Too few to judge. Ten items or groups is the least, more is better." };
const f = (v) => String(+v.toPrecision(3));
export default {
  render({ model, el }) {
    const st = document.createElement("style"); st.textContent = css; const l = document.createElement("label"); l.textContent = "One item per line: old score, new score, and a group if you have one. Higher is better.";
    const t = document.createElement("textarea"); t.value = model.get("text") ?? ""; t.placeholder = "0.71, 0.74\n0.66, 0.69"; t.setAttribute("aria-label", l.textContent); const out = document.createElement("div"); out.setAttribute("aria-live", "polite");
    const go = () => {
      const { rows, skipped } = parse(t.value); out.replaceChildren(); if (rows.length < 2) return; const r = test(rows), add = (x, c) => { const p = document.createElement("p"); p.textContent = x; if (c) p.className = c; out.append(p); };
      add(say[r.verdict], "v"); add(`Difference ${f(r.diff)}, likely between ${f(r.lo)} and ${f(r.hi)}. ${r.n} items${r.grouped ? ` in ${r.groups} groups` : ""}${skipped ? `, ${skipped} lines skipped` : ""}.`);
      const m = Math.max(Math.abs(r.lo), Math.abs(r.hi), 1e-12) * 1.25, X = (v) => 300 + (v / m) * 280, NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"); s.setAttribute("viewBox", "0 0 600 56"); s.setAttribute("role", "img"); s.setAttribute("aria-label", "The likely range of the difference, against zero");
      s.innerHTML = `<line x1="20" x2="580" y1="22" y2="22" stroke="currentColor" stroke-opacity=".25"/><line x1="300" x2="300" y1="6" y2="38" stroke="currentColor"/><line x1="${X(r.lo)}" x2="${X(r.hi)}" y1="22" y2="22" style="stroke:var(--amber)" stroke-width="6" stroke-linecap="round"/><circle cx="${X(r.diff)}" cy="22" r="7" style="fill:var(--amber)"/><text x="300" y="53" text-anchor="middle">no difference</text>`; out.append(s);
      add("This only covers the items you gave it. A different data split or training seed adds more doubt.");
    };
    t.oninput = () => { model.set("text", t.value); model.save_changes(); go(); }; if (model.get("published")) {
      const d = document.createElement("details"), s = document.createElement("summary"), p = document.createElement("pre"); s.textContent = "The scores: old, new"; p.textContent = t.value; d.append(s, p); el.append(st, out, d); return go();
    }
    el.append(st, l, t, out); go();
  },
};
