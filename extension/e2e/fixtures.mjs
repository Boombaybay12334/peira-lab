import http from "node:http";
import net from "node:net";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export function makeClips() {
  const dir = mkdtempSync(path.join(tmpdir(), "peira-clips-"));
  const make = (name, source) => {
    const out = path.join(dir, name);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", source, "-t", "120", "-c:v", "libvpx", "-b:v", "200k", "-g", "20", out]);
    return readFileSync(out);
  };
  return { "clip.webm": make("clip.webm", "testsrc2=size=640x360:rate=10"), "black.webm": make("black.webm", "color=c=black:size=640x360:rate=10") };
}

export const isFree = (port) => new Promise((resolve) => {
  const s = net.createServer().once("error", () => resolve(false)).once("listening", () => s.close(() => resolve(true)));
  s.listen(port, "127.0.0.1");
});

const VTT = `WEBVTT

00:00.000 --> 00:20.000
the first line about gradients

00:20.000 --> 00:40.000
<v Teacher>then the learning rate</v>

01:50.000 --> 01:59.000
a far away closing line
`;

const prose = "Gradient descent moves the parameters a little against the slope, until the loss stops falling. ".repeat(6);
const video = (src, extra = "") => `<video id="v" src="${src}" controls muted preload="auto" style="width:640px;height:360px">${extra}</video>`;
const html = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:20px">${body}`;

export function fixtureSite(clips) {
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, "http://x").pathname.slice(1);
    const port = server.address().port;
    const other = `http://127.0.0.1:${port}`;
    const send = (type, body) => {
      const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? "");
      if (range) {
        const from = Number(range[1]), to = range[2] ? Number(range[2]) : body.length - 1;
        res.writeHead(206, { "content-type": type, "content-range": `bytes ${from}-${to}/${body.length}`, "accept-ranges": "bytes" });
        return res.end(body.subarray(from, to + 1));
      }
      res.writeHead(200, { "content-type": type, "accept-ranges": "bytes" });
      res.end(body);
    };
    if (clips[name]) return send("video/webm", clips[name]);
    if (name === "cc.vtt") return send("text/vtt", Buffer.from(VTT));
    const pages = {
      "video.html": html("Lecture 3", video("/clip.webm", '<track kind="captions" srclang="en" src="/cc.vtt">')),
      "tainted.html": html("Other origin", video(`${other}/clip.webm`)),
      "black.html": html("Dark", video("/black.webm")),
      "embed.html": html("Course week 2", `<h1>Course</h1><iframe src="${other}/video.html" allow="autoplay" style="width:700px;height:420px;border:0"></iframe>`),
      "article.html": html("An article", `<nav>menu words</nav><article><h1>Optimisers</h1><p>${prose}</p></article><textarea>typed secret</textarea>`),
      "login.html": html("Sign in", `<article><p>${prose}</p></article><input type="password">`),
    };
    if (pages[name]) return send("text/html; charset=utf-8", Buffer.from(pages[name]));
    res.writeHead(404).end();
  });
  return server;
}

/** Just enough of the Lab's API, following docs/CONTRACT.md. */
export function mockLab(port) {
  const lab = { calls: [], sites: [], server: null };
  const handler = (req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const reply = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return reply(403, { detail: "Wrong host" });
      const body = raw ? JSON.parse(raw) : undefined;
      const route = `${req.method} ${req.url}`;
      if (route === "POST /api/pair/extension/claim") return body.code === "4821" ? reply(200, { token: "test-token" }) : reply(400, { detail: "That code did not match" });
      if (req.headers["x-peira-token"] !== "test-token") return reply(401, { detail: "Pair the extension first" });
      lab.calls.push({ route, body });
      if (route === "GET /api/sites") return reply(200, { sites: lab.sites });
      if (route === "PUT /api/sites") { lab.sites = body.sites; return reply(200, { sites: lab.sites }); }
      if (route === "GET /api/settings") return reply(200, { theme: "dusk" });
      if (lab.refuse) return reply(lab.refuse, { detail: "Not this one" });
      return reply(200, { id: `e_${lab.calls.length}` });
    });
  };
  lab.start = () => new Promise((resolve) => (lab.server = http.createServer(handler)).listen(port, "127.0.0.1", resolve));
  lab.stop = () => new Promise((resolve) => { lab.server.closeAllConnections(); lab.server.close(resolve); });
  lab.of = (route) => lab.calls.filter((c) => c.route === route).map((c) => c.body);
  return lab;
}
