/* The small anywidget (AFM) host that runs inside the sandboxed instrument frame.
   Plain script on purpose: it is inlined into the frame's srcdoc, and tested as it is. */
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
  const same = (a, b) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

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

function bootFrame(win) {
  // The content policy cannot govern peer connections, so they are taken away here.
  for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) {
    Object.defineProperty(win, name, { value: undefined });
  }
  const post = (message) => win.parent.postMessage(Object.assign({ peira: "instrument" }, message), "*");
  const abort = new AbortController();
  let host = null;

  const wear = (data) => {
    win.document.documentElement.dataset.theme = data.theme;
    for (const [name, colour] of Object.entries(data.look || {})) win.document.documentElement.style.setProperty("--" + name, colour);
  };

  win.addEventListener("error", (event) => post({ type: "error", message: String(event.message) }));
  win.addEventListener("unhandledrejection", (event) => post({ type: "error", message: String((event.reason && event.reason.message) || event.reason) }));
  win.addEventListener("message", async (event) => {
    if (event.source !== win.parent) return;
    const data = event.data || {};
    if (data.type === "init" && !host) {
      host = createModel(data.state, post);
      wear(data);
      for (const font of data.fonts || []) win.document.fonts.add(new win.FontFace(font.name, font.data));
      const url = win.URL.createObjectURL(new win.Blob([data.source], { type: "text/javascript" }));
      try {
        const module = await import(url);
        await startWidget(module.default, host.model, win.document.getElementById("el"), abort.signal);
        post({ type: "rendered" });
      } catch (error) {
        post({ type: "error", message: String((error && error.message) || error) });
      }
    } else if (data.type === "change" && host) host.receive(data.changes);
    else if (data.type === "custom" && host) host.message(data.content);
    else if (data.type === "theme") wear(data);
  });
  win.addEventListener("pagehide", () => abort.abort());
  post({ type: "ready" });
}
