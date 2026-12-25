/* The small anywidget (AFM) host that runs inside the sandboxed instrument frame.
   Plain script on purpose: it is inlined into the frame's srcdoc, and tested as it is. */
const same = (a, b) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

function createModel(initial, post) {
  const state = Object.assign({}, initial);
  const listeners = new Map();
  let dirty = {};

  function emit(name, ...args) {
    for (const entry of (listeners.get(name) || []).slice()) {
      try {
        entry.fn.apply(entry.context || null, args);
      } catch (error) {
        post({ type: "error", message: String((error && error.message) || error) });
      }
    }
  }

  function apply(key, value) {
    state[key] = value;
    emit("change:" + key, model, value);
  }

  const model = {
    get: (key) => state[key],
    set(key, value) {
      const changes = typeof key === "object" && key !== null ? key : { [key]: value };
      let changed = false;
      for (const [k, v] of Object.entries(changes)) {
        if (same(state[k], v)) continue;
        dirty[k] = v;
        changed = true;
        apply(k, v);
      }
      if (changed) emit("change", model);
    },
    on(name, fn, context) {
      for (const n of name.split(" ")) listeners.set(n, (listeners.get(n) || []).concat({ fn, context }));
    },
    off(name, fn) {
      if (!name) return listeners.clear();
      for (const n of name.split(" ")) {
        listeners.set(n, fn ? (listeners.get(n) || []).filter((e) => e.fn !== fn) : []);
      }
    },
    save_changes() {
      if (!Object.keys(dirty).length) return;
      post({ type: "save", changes: dirty });
      dirty = {};
    },
    send(content) {
      post({ type: "msg", content });
    },
  };

  return {
    model,
    /** A change coming from the Lab: update and notify, but do not send it back. */
    receive(changes) {
      let changed = false;
      for (const [k, v] of Object.entries(changes)) {
        if (same(state[k], v)) continue;
        changed = true;
        apply(k, v);
      }
      if (changed) emit("change", model);
    },
    message(content, buffers) {
      emit("msg:custom", content, buffers || []);
    },
  };
}

async function startWidget(exported, model, el, signal) {
  let widget = exported;
  if (typeof widget === "function") widget = await widget();
  if (!widget || typeof widget.render !== "function") {
    throw new Error("This instrument has no default export with a render function.");
  }
  if (widget.initialize) await widget.initialize({ model, signal });
  await widget.render({ model, el, signal });
}

/** The content policy cannot govern peer connections, so they are taken away here. */
function seal(win) {
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) {
    Object.defineProperty(win, name, { value: undefined });
  }
}

function wear(win, data) {
  win.document.documentElement.dataset.theme = data.theme;
  for (const [name, colour] of Object.entries(data.look || {})) win.document.documentElement.style.setProperty("--" + name, colour);
}

const load = (win, source) => import(win.URL.createObjectURL(new win.Blob([source], { type: "text/javascript" })));
const inWords = (error) => String((error && error.message) || error);

/** On the bench: everything comes from the Lab, by message. */
function bootFrame(win) {
  seal(win);
  const post = (message) => win.parent.postMessage(Object.assign({ peira: "instrument" }, message), "*");
  const abort = new AbortController();
  let host = null;
  let widget = null;

  win.addEventListener("error", (event) => post({ type: "error", message: String(event.message) }));
  win.addEventListener("unhandledrejection", (event) => post({ type: "error", message: inWords(event.reason) }));
  win.addEventListener("message", async (event) => {
    if (event.source !== win.parent) return;
    const data = event.data || {};
    if (data.type === "init" && !host) {
      host = createModel(data.state, post);
      wear(win, data);
      for (const font of data.fonts || []) win.document.fonts.add(new win.FontFace(font.name, font.data));
      try {
        widget = (await load(win, data.source)).default;
        await startWidget(widget, host.model, win.document.getElementById("el"), abort.signal);
        post({ type: "rendered" });
      } catch (error) {
        post({ type: "error", message: inWords(error) });
      }
    } else if (data.type === "change" && host) host.receive(data.changes);
    else if (data.type === "custom" && host) host.message(data.content);
    else if (data.type === "theme") wear(win, data);
    else if (data.type === "credits") {
      // Where it comes from and what is guessed, if the instrument can say.
      let credits = {};
      try {
        credits = (widget && typeof widget.credits === "function" && (await widget.credits(data.state))) || {};
      } catch (error) {
        post({ type: "error", message: inWords(error) });
      }
      const list = (x) => (Array.isArray(x) ? x.map(String) : []);
      post({ type: "credits", sources: list(credits.sources), guessed: list(credits.guessed) });
    }
  });
  win.addEventListener("pagehide", () => abort.abort());
  post({ type: "ready" });
}

/** In an article: the page holds all it needs, and asks nobody for anything. */
async function bootScene(win) {
  seal(win);
  const doc = win.document;
  const scene = JSON.parse(doc.getElementById("scene").textContent);
  const post = (message) => win.parent !== win && win.parent.postMessage(Object.assign({ peira: "instrument" }, message), "*");
  wear(win, scene);
  const host = createModel(scene.state, (message) => {
    if (message.type !== "msg") return;
    const known = scene.replies.find((r) => same(r.ask, message.content));
    if (known) win.setTimeout(() => host.message(known.answer), 0);
  });
  const el = doc.getElementById("el");
  const foot = doc.createElement("footer");
  for (const [name, list, none] of [["Sources", scene.sources, "none given"], ["Guessed", scene.guessed, "nothing marked"]]) {
    const p = doc.createElement("p");
    p.textContent = `${name}: ${list.length ? list.join("; ") : none}.`.replace(/([.?!])\.$/, "$1");
    foot.append(p);
  }
  el.after(foot);
  win.addEventListener("message", async (event) => {
    if (event.source !== win.parent || !event.data || event.data.type !== "still") return;
    try {
      post({ type: "still", data: await still(win) });
    } catch (error) {
      post({ type: "still", data: "", message: inWords(error) });
    }
  });
  try {
    await startWidget((await load(win, scene.source)).default, host.model, el, new AbortController().signal);
    await doc.fonts.ready;
    // What it draws may follow an answer that comes a moment later.
    win.setTimeout(() => post({ type: "rendered", height: doc.body.getBoundingClientRect().height }), 120);
  } catch (error) {
    el.textContent = "This scene could not be drawn.";
    post({ type: "error", message: inWords(error) });
  }
}

/** A picture of the page as it is now, drawn by the page itself. */
async function still(win) {
  const doc = win.document;
  const live = [...doc.body.querySelectorAll("canvas")];
  const body = doc.body.cloneNode(true);
  body.querySelectorAll("script").forEach((s) => s.remove());
  body.querySelectorAll("canvas").forEach((c, i) => {
    const picture = doc.createElement("img");
    picture.src = live[i].toDataURL();
    picture.style.cssText = `${c.style.cssText};width:${live[i].clientWidth}px;height:${live[i].clientHeight}px`;
    c.replaceWith(picture);
  });
  const w = Math.max(320, win.innerWidth);
  const h = Math.min(4000, Math.max(200, Math.ceil(doc.body.getBoundingClientRect().height)));
  const css = [...doc.head.querySelectorAll("style")].map((s) => s.textContent).join("\n").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const root = doc.documentElement;
  const dress = (root.getAttribute("style") || "").replace(/"/g, "'");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="scene" data-theme="${root.dataset.theme}" style="${dress}" width="${w}" height="${h}"><style>${css}</style><foreignObject width="100%" height="100%">${new win.XMLSerializer().serializeToString(body)}</foreignObject></svg>`;
  const picture = new win.Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await picture.decode();
  await new Promise((r) => win.setTimeout(r, 250)); // its letters are unpacked a moment after it is
  const canvas = doc.createElement("canvas");
  canvas.width = w * 2;
  canvas.height = h * 2;
  const pen = canvas.getContext("2d");
  pen.fillStyle = win.getComputedStyle(doc.body).backgroundColor;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}
