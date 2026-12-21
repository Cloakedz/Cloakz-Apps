// Plays games made as web pages. Each one gets its own address (game://<id>/) and its own storage, so what it saves stays
// with it through every update and no game can read another's.
const { BrowserWindow, session, shell } = require("electron");
const path = require("path"), fs = require("fs"), zlib = require("zlib"), { Readable } = require("stream");
const { inside } = require("./engine.js");
const MIME = { html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json", wasm: "application/wasm", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", m4a: "audio/mp4", flac: "audio/flac", mp4: "video/mp4", webm: "video/webm",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", txt: "text/plain; charset=utf-8", gltf: "model/gltf+json", glb: "model/gltf-binary" };
const open = new Map(), handled = new Map();

function serve(file, req) {
  let st; try { st = fs.statSync(file); } catch {}
  if (!st || !st.isFile()) return new Response("Not found", { status: 404 });
  // Unity web builds ship ready-compressed files: hand them over unpacked
  const enc = /\.gz$/i.test(file) ? "gzip" : /\.br$/i.test(file) ? "br" : "";
  const h = { "Content-Type": MIME[path.extname(enc ? file.slice(0, -3) : file).slice(1).toLowerCase()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-cache" };
  if (enc) { delete h["Accept-Ranges"]; const un = enc === "gzip" ? zlib.createGunzip() : zlib.createBrotliDecompress(); fs.createReadStream(file).on("error", e => un.destroy(e)).pipe(un); return new Response(Readable.toWeb(un), { headers: h }); }
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  let a = 0, b = st.size - 1, status = 200;
  if (m && (m[1] || m[2])) {   // sound and video ask for pieces
    if (m[1]) { a = +m[1]; if (m[2]) b = Math.min(b, +m[2]); } else a = Math.max(0, st.size - +m[2]);
    if (a > b) return new Response("", { status: 416, headers: { "Content-Range": "bytes */" + st.size } });
    status = 206; h["Content-Range"] = `bytes ${a}-${b}/${st.size}`;
  }
  h["Content-Length"] = String(Math.max(0, b - a + 1));
  return new Response(st.size ? Readable.toWeb(fs.createReadStream(file, { start: a, end: b })) : "", { status, headers: h });
}

function focus(id) { const w = open.get(id); if (!w || w.isDestroyed()) return false; if (w.isMinimized()) w.restore(); w.focus(); return true; }

function openGame({ id, name, dir, entry, icon, onClose }) {
  const ses = session.fromPartition("persist:game-" + id);
  if (!handled.has(id)) {
    ses.protocol.handle("game", q => {
      const u = new URL(q.url); let rel; try { rel = decodeURIComponent(u.pathname).replace(/^\/+/, ""); } catch { rel = ""; }
      const f = u.hostname === id && inside(handled.get(id), rel || "index.html");
      return f ? serve(f, q) : new Response("Not found", { status: 404 });
    });
    const fine = new Set(["fullscreen", "pointerLock", "keyboardLock"]);
    ses.setPermissionRequestHandler((_w, p, cb) => cb(fine.has(p))); ses.setPermissionCheckHandler((_w, p) => fine.has(p));
  }
  handled.set(id, dir);
  const w = new BrowserWindow({ width: 1280, height: 800, backgroundColor: "#000000", title: name, icon, autoHideMenuBar: true,
    webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false } });
  open.set(id, w);
  w.on("page-title-updated", e => e.preventDefault());
  w.on("closed", () => { open.delete(id); onClose(); });
  const c = w.webContents, web = u => { if (/^https?:/i.test(u)) shell.openExternal(u); };
  c.setWindowOpenHandler(({ url }) => { web(url); return { action: "deny" }; });
  c.on("will-navigate", (e, url) => { if (!url.startsWith(`game://${id}/`)) { e.preventDefault(); web(url); } });
  c.on("will-prevent-unload", e => e.preventDefault());   // "are you sure" pages must not make the window impossible to close
  c.on("before-input-event", (e, k) => {
    if (k.type !== "keyDown") return;
    if (k.key === "F11" || (k.key === "Enter" && k.alt)) { w.setFullScreen(!w.isFullScreen()); e.preventDefault(); }
    else if (k.key === "F12") c.toggleDevTools();
  });
  w.loadURL(`game://${id}/` + entry.split("/").map(encodeURIComponent).join("/"));
}
module.exports = { open: openGame, focus, serve };
