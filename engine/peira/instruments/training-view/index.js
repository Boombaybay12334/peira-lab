// Loss on top, gradient size per layer below. A layer that fades to nothing has stopped learning.
const css = `.k{display:flex;gap:14px;flex-wrap:wrap;margin:0 0 6px}.k span{display:inline-flex;align-items:center;gap:6px}
i{width:14px;height:3px;display:inline-block}svg{width:100%;display:block;overflow:visible}text{font-size:14px;fill:currentColor}.q{opacity:.75}p{margin:6px 0}`;
const HUES = { dusk: ["#eda868", "#93b3ea", "#b5c98a", "#e59ab6", "#bcabef", "#7fd0c6"], day: ["#6b1f0d", "#1f4280", "#3c5a16", "#8a1f52", "#4b2f95", "#0f5750"] };
const S = (n, a, ...c) => { const e = document.createElementNS("http://www.w3.org/2000/svg", n); for (const k in a) e.setAttribute(k, a[k]); e.append(...c); return e; };
const num = (v) => (v === 0 ? "0" : Math.abs(v) >= 1000 || Math.abs(v) < 0.001 ? v.toExponential(1) : String(+v.toPrecision(3)));
export default {
  render({ model, el, signal }) {
    const style = document.createElement("style"); style.textContent = css;
    const box = document.createElement("div"); el.append(style, box);
    const ask = () => model.send({ bench: model.get("bench") || "" });
    const draw = ({ rows, layers }) => {
      box.replaceChildren();
      if (!rows.length) {
        const p = document.createElement("p"); p.textContent = "Nothing yet. In your training loop:"; const c = document.createElement("pre");
        c.textContent = "from peira_track import log, watch\nwatch(model)\nlog(step, loss=loss.item())"; box.append(p, c); return;
      }
      const hue = HUES[document.documentElement.dataset.theme] ?? HUES.dusk, W = 640, H = 190, L = 56, x = rows.map((r, i) => (typeof r.step === "number" ? r.step : i)), x0 = Math.min(...x), x1 = Math.max(...x, x0 + 1);
      const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - 8);
      const names = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !["t", "step", "grad"].includes(k) && rows.some((r) => Number.isFinite(r[k]))).slice(0, 6);
      const vals = names.flatMap((n) => rows.map((r) => r[n])).filter(Number.isFinite), pos = vals.every((v) => v > 0), lo = Math.min(...vals), hi = Math.max(...vals);
      const log = pos && hi / lo > 50, f = log ? Math.log10 : (v) => v, a = f(lo), b = f(hi) === a ? a + 1 : f(hi), Y = (v) => H - 22 - ((f(v) - a) / (b - a)) * (H - 36);
      const key = document.createElement("div"); key.className = "k";
      names.forEach((n, i) => { const s = document.createElement("span"), m = document.createElement("i"); m.style.background = hue[i]; const last = [...rows].reverse().find((r) => Number.isFinite(r[n])); s.append(m, `${n} ${num(last[n])}`); key.append(s); });
      const v = S("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${names.join(", ")} over ${rows.length} points` });
      for (const t of [lo, hi]) v.append(S("line", { x1: L, x2: W - 8, y1: Y(t), y2: Y(t), stroke: "currentColor", "stroke-opacity": 0.2 }), S("text", { x: L - 8, y: Y(t) + 5, "text-anchor": "end" }, num(t)));
      v.append(S("text", { x: L, y: H - 2, class: "q" }, `step ${x0}`), S("text", { x: W - 8, y: H - 2, "text-anchor": "end", class: "q" }, `step ${x1}${log ? " (log scale)" : ""}`));
      names.forEach((n, i) => { let d = "", up = true; rows.forEach((r, j) => { if (!Number.isFinite(r[n]) || (log && r[n] <= 0)) { up = true; return; } d += `${up ? "M" : "L"}${X(x[j]).toFixed(1)} ${Y(r[n]).toFixed(1)}`; up = false; }); v.append(S("path", { d, fill: "none", stroke: hue[i], "stroke-width": 2 })); });
      box.append(key, v);
      const bad = names.find((n) => { const l = rows[rows.length - 1][n]; return l === undefined ? false : !Number.isFinite(l); });
      if (bad || rows.some((r) => Object.values(r).some((q) => q === "nan" || q === "inf"))) { const p = document.createElement("p"); p.textContent = "A number stopped being a number (nan or inf). Look at the step just before it."; box.append(p); }
      if (layers.length) {
        const g = rows.filter((r) => r.grad), m = Math.max(1, Math.ceil(g.length / 120)), cols = g.filter((_, i) => i % m === 0), all = cols.flatMap((r) => layers.map((l) => r.grad[l])).filter((q) => q > 0);
        const gl = Math.log10(Math.min(...all)), gh = Math.log10(Math.max(...all)), R = 20, lw = 190, cw = (W - lw - 8) / cols.length;
        const p = document.createElement("p"); p.textContent = "How big each layer's gradient is. Darker means smaller."; const s = S("svg", { viewBox: `0 0 ${W} ${layers.length * R + 4}`, role: "img", "aria-label": "Gradient size per layer over time" });
        layers.forEach((l, i) => { s.append(S("text", { x: 0, y: i * R + 15 }, l.length > 24 ? "…" + l.slice(-23) : l)); cols.forEach((r, j) => { const q = r.grad[l], k = q > 0 ? (Math.log10(q) - gl) / (gh - gl || 1) : 0; const c = S("rect", { x: lw + j * cw, y: i * R + 1, width: cw + 0.4, height: R - 3, fill: hue[0], "fill-opacity": 0.08 + 0.92 * k }); c.append(S("title", {}, `${l}, step ${r.step}: ${q === undefined ? "none" : num(q)}`)); s.append(c); }); });
        box.append(p, s);
      }
    };
    model.on("msg:custom", (m) => { if (m?.rows) draw(m); });
    ask(); if (model.get("published")) return;
    const t = setInterval(ask, 1500); signal?.addEventListener("abort", () => clearInterval(t)); return () => clearInterval(t);
  },
};
