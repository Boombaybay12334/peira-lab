// Invented, neutral content for the mock engine, with placeholder pages drawn in code.

const DAY = 86_400_000;
export const at = (daysAgo, h, m) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  d.setHours(h, m, 0, 0);
  return d.toISOString();
};

const PROSE = {
  d_1234567890: [
    "Gradient descent moves the parameters a small step against the slope of the loss.",
    "The learning rate decides how large that step is, and a poor choice shows quickly.",
    "When the step is too large the loss climbs instead of falling.",
    "A minibatch gives a noisy but cheap estimate of the true gradient.",
    "Momentum keeps a running average, so that narrow valleys are crossed less wildly.",
    "We check the implementation by comparing it with a numerical derivative.",
    "Scaling the inputs makes the surface rounder and the descent steadier.",
    "Nothing here depends on the particular shape of the network.",
  ],
  d_9876543210: [
    "The harbour records list grain, oil and timber arriving in the same week.",
    "Merchants wrote of the tolls with a patience that suggests long practice.",
    "A single surviving ledger cannot tell us how common such voyages were.",
    "The council met in winter, when the sea was closed to most ships.",
    "Later writers remembered the walls and forgot the warehouses behind them.",
    "Inscriptions give the names of officials but seldom what they did.",
  ],
};

export const DOCS = [
  { id: "d_1234567890", title: "Dive into Deep Learning", pages: 320, kind: "pdf", ready: true, progress: 1, missing: false, trail: "deep-learning" },
  { id: "d_9876543210", title: "Harbours of the Old Sea: a history of trade", pages: 140, kind: "pdf", ready: false, progress: 0.62, missing: false, trail: "harbours" },
  { id: "d_5555555555", title: "Notes on measure theory", pages: 58, kind: "pdf", ready: true, progress: 1, missing: true, trail: null },
];

const HEADINGS = {
  d_1234567890: ["Following the slope", "Choosing a learning rate", "Minibatches", "Momentum"],
  d_9876543210: ["The winter council", "Ledgers and tolls", "What the stones say"],
};

export function pageLines(doc, n) {
  const prose = PROSE[doc] ?? PROSE.d_1234567890;
  return Array.from({ length: 22 }, (_, i) => prose[(n * 3 + i) % prose.length]);
}
export const heading = (doc, n) => {
  const h = HEADINGS[doc] ?? HEADINGS.d_1234567890;
  return h[n % h.length];
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** A page as a picture. `marked` underlines a few lines, as a reader would. */
export function pageSvg(doc, n, marked = false) {
  const title = DOCS.find((d) => d.id === doc)?.title ?? "A book";
  const lines = pageLines(doc, n)
    .map((l, i) => {
      const y = 190 + i * 33 + Math.floor(i / 6) * 18;
      const mark = marked && (i === 4 || i === 5) ? `<rect x="60" y="${y + 7}" width="${l.length * 6.55}" height="3" fill="#c8702e"/>` : "";
      return `${mark}<text x="60" y="${y}" font-size="15">${esc(l)}</text>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 850" width="600" height="850"><rect width="600" height="850" fill="#fbf7ee"/><g font-family="Georgia, serif" fill="#2b231c"><text x="60" y="60" font-size="12" fill="#8a7a68">${esc(title)}</text><text x="540" y="60" font-size="12" text-anchor="end" fill="#8a7a68">${n}</text><text x="60" y="135" font-size="28">${esc(heading(doc, n))}</text>${lines}</g></svg>`;
}

export function videoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360"><rect width="640" height="360" fill="#203029"/><g stroke="#e9e4d6" stroke-width="2" fill="none"><path d="M90 300V70M90 300H420"/><path d="M90 300L300 150" stroke="#e7b36d" stroke-width="5"/><path d="M90 300L210 90" stroke="#9fc1d8" stroke-width="5"/></g><g fill="#e9e4d6" font-family="Georgia, serif" font-size="30"><text x="310" y="145">v</text><text x="215" y="85">Av</text><text x="420" y="230">A = [2 1; 0 3]</text></g></svg>`;
}

/** A small real PDF, so the reader has something honest to draw. */
export function makePdf(doc) {
  const info = DOCS.find((d) => d.id === doc) ?? DOCS[0];
  const pdfText = (s) => s.replace(/[\\()]/g, "\\$&");
  const objects = [];
  const add = (body) => objects.push(body);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // the page tree, filled below
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>");
  const kids = [];
  for (let n = 1; n <= info.pages; n++) {
    const text = (size, x, y, s) => `BT /F1 ${size} Tf ${x} ${y} Td (${pdfText(s)}) Tj ET\n`;
    let stream = text(9, 60, 800, info.title) + text(9, 520, 800, String(n)) + text(22, 60, 740, heading(doc, n));
    pageLines(doc, n).forEach((l, i) => (stream += text(11.5, 60, 700 - i * 24 - Math.floor(i / 6) * 12, l)));
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const page = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`);
    kids.push(`${page} 0 R`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${info.pages} >>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

let serial = 0;
const ev = (trail, kind, ts, source, extra = {}) => ({
  id: `e_${String(++serial).padStart(10, "0")}`,
  ts,
  trail,
  kind,
  source,
  capture: null,
  text: "",
  caption: "",
  marks: [],
  confidence: 0.9,
  likely: false,
  by: "you",
  code: null,
  ...extra,
});

const book = (doc, page, from = "tab") => ({ type: "pdf", doc, title: DOCS.find((d) => d.id === doc).title, page, url: null, second: null, app: "Samsung Notes", from });
const pic = (name) => `captures/2026-12/${name}.svg`;

export function events() {
  serial = 0;
  const dl = "d_1234567890";
  const hb = "d_9876543210";
  const video = (second) => ({ type: "video", title: "Linear algebra, lecture 6: eigenvectors", course: "Linear algebra", url: "https://www.youtube.com/watch?v=example", second, from: "laptop" });
  const read = (doc, a, b, seconds) => ({ ...book(doc, a, "laptop"), pages: [a, b], seconds });
  const code = (source, extra) => ({ cell: "descent", source, ...extra });
  const list = [
    ev("deep-learning", "read", at(3, 21, 5), read(dl, 271, 275, 840), { likely: true }),
    ev("deep-learning", "kept", at(3, 21, 31), book(dl, 276), { capture: pic("page-d_1234567890-276"), text: pageLines(dl, 276).slice(0, 4).join(" ") }),
    ev("deep-learning", "read", at(0, 9, 40), read(dl, 278, 284, 1500)),
    ev("deep-learning", "kept", at(0, 9, 52), book(dl, 281), {
      capture: pic("page-d_1234567890-281"),
      marks: ["When the step is too large the loss climbs instead of falling.", "A minibatch gives a noisy but cheap estimate of the true gradient."],
      text: pageLines(dl, 281).join(" "),
      caption: "Try this with a bigger step and watch it break.",
    }),
    ev("deep-learning", "broke", at(0, 10, 14), { type: "code", title: "Descent bench", from: "laptop" }, {
      code: code("for step in range(50):\n    w -= lr * grad(w)", { error: "Traceback (most recent call last):\n  File \"descent\", line 2\nNameError: name 'lr' is not defined" }),
    }),
    ev("deep-learning", "fixed", at(0, 10, 19), { type: "code", title: "Descent bench", from: "laptop" }, {
      code: code("lr = 0.1\nfor step in range(50):\n    w -= lr * grad(w)", { diff: "@@ -1,2 +1,3 @@\n+lr = 0.1\n for step in range(50):\n     w -= lr * grad(w)", output: "" }),
    }),
    ev("deep-learning", "wrote", at(0, 10, 31), { type: "note", title: "A line", from: "laptop" }, { text: "The learning rate is the whole argument of this chapter." }),
    ev("deep-learning", "kept", at(0, 11, 5), book(dl, 283), { capture: pic("page-d_1234567890-283"), by: "agent:claude", text: pageLines(dl, 283).slice(2, 7).join(" ") }),
    ev("linear-algebra", "watched", at(1, 19, 12), video(754), {
      capture: pic("video"),
      text: "so an eigenvector is a direction the matrix only stretches. It does not turn it at all, and the amount of stretch is the eigenvalue.",
    }),
    ev("linear-algebra", "watched", at(1, 19, 40), video(1522), { capture: pic("video"), text: "now repeat the map many times and the largest eigenvalue takes over." }),
    ev("harbours", "kept", at(6, 16, 3), book(hb, 34), { capture: pic("page-d_9876543210-34"), marks: ["A single surviving ledger cannot tell us how common such voyages were."], text: pageLines(hb, 34).join(" ") }),
    ev("harbours", "read", at(6, 16, 20), read(hb, 35, 41, 960)),
  ];
  const broke = list.find((e) => e.kind === "broke");
  list.find((e) => e.kind === "fixed").code.fixes = broke.id;
  return list;
}

export const TRAILS = [
  { slug: "deep-learning", title: "Dive into Deep Learning", kind: "book", created: at(20, 20, 0) },
  { slug: "linear-algebra", title: "Linear algebra lectures", kind: "course", created: at(14, 19, 0) },
  { slug: "harbours", title: "Harbours of the Old Sea", kind: "book", created: at(30, 15, 0) },
];

export const trayItems = () => [
  {
    id: "t_1", ts: at(0, 11, 20), picture: "/api/tray/t_1/picture", app: "Samsung Notes", reason: "It looks like a page from a book, but two pages match almost equally.",
    text_preview: "Momentum keeps a running average", near: { trail: "deep-learning", title: "Dive into Deep Learning" },
    guess: { doc: "d_1234567890", title: "Dive into Deep Learning", page: 281, confidence: 0.52 },
  },
  { id: "t_2", ts: at(1, 20, 2), picture: "/api/tray/t_2/picture", app: "YouTube", reason: "No book or lecture in the Lab matches the words on it.", text_preview: "A drawing of two arrows", near: { trail: "linear-algebra", title: "Linear algebra lectures" }, guess: null },
  { id: "t_3", ts: at(2, 13, 45), picture: "/api/tray/t_3/picture", app: null, reason: "There are too few words on it to place it.", text_preview: "", near: null, guess: null },
];

const INSTRUMENT = `// Gradient descent on a single bowl: move the slider and watch the steps.
export default {
  render({ model, el, signal }) {
    el.innerHTML = '<label>Learning rate <input type="range" min="0.05" max="1.05" step="0.05"> <output></output></label><svg viewBox="-110 -10 220 120" width="100%" height="190"></svg><p></p>';
    const input = el.querySelector("input"), out = el.querySelector("output"), svg = el.querySelector("svg"), note = el.querySelector("p");
    const draw = () => {
      const lr = model.get("lr") ?? 0.2;
      input.value = lr; out.textContent = lr.toFixed(2);
      let w = 90, path = "", dots = "";
      for (let i = 0; i < 12; i++) {
        const x = Math.max(-100, Math.min(100, w)), y = 100 - (x * x) / 100;
        path += (i ? "L" : "M") + x + " " + y;
        dots += '<circle cx="' + x + '" cy="' + y + '" r="2.6" fill="var(--amber)"/>';
        w -= lr * 2 * w;
      }
      let bowl = "M-100 0";
      for (let x = -100; x <= 100; x += 5) bowl += "L" + x + " " + (100 - (x * x) / 100);
      svg.innerHTML = '<path d="' + bowl + '" fill="none" stroke="var(--quiet)"/><path d="' + path + '" fill="none" stroke="var(--amber)" stroke-width="0.8"/>' + dots;
      note.textContent = lr > 1 ? "The steps grow. It diverges." : lr > 0.5 ? "It overshoots, then settles." : "It walks down one side.";
    };
    input.addEventListener("input", () => { model.set("lr", Number(input.value)); model.save_changes(); }, { signal });
    model.on("change:lr", draw);
    draw();
  }
};
`;

export const INSTRUMENTS = [{ name: "training-view", title: "Descent on a bowl", about: "See how the learning rate changes the steps.", builtin: true, data: false, source: INSTRUMENT }];

export const bench = () => ({
  slug: "descent",
  title: "Trying the descent",
  updated: at(0, 10, 19),
  canvas: {
    nodes: [
      { id: "page", type: "file", file: "Dive into Deep Learning.pdf", x: 0, y: 0, width: 360, height: 540, peira: { kind: "page", doc: "d_1234567890", page: 281 } },
      { id: "cell", type: "file", file: "cells/descent.py", x: 420, y: 0, width: 460, height: 300, peira: { kind: "cell", cell: "descent" } },
      { id: "note", type: "text", x: 420, y: 340, width: 300, height: 200, text: "## What to check\n\n- does the loss fall every step?\n- what happens above **1.0**?" },
      { id: "bowl", type: "file", file: "instruments/training-view/index.js", x: 920, y: 0, width: 420, height: 340, peira: { kind: "instrument", name: "training-view", state: { lr: 0.8 } } },
    ],
    edges: [{ id: "e1", fromNode: "page", fromSide: "right", toNode: "cell", toSide: "left" }],
  },
  cells: { descent: "lr = 0.1\nw = 4.0\nfor step in range(5):\n    w -= lr * 2 * w\n    print(step, round(w, 3))\n" },
  outputs: {},
});

export const settings = () => ({
  screenshots_dir: "~/Pictures/Screenshots",
  reading_apps: ["Samsung Notes", "Notes", "Chrome", "Samsung Internet", "YouTube", "Coursera", "Kindle", "Readest"],
  send_all_apps: false,
  check_ins: true,
  meaning_search: true,
  agent: false,
  theme: "dusk",
  screenshot_cutoff: 0.4,
});
