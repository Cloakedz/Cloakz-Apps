// Redcrow Games: your own games in one place, kept up to date.
// Updates come two ways: drop a new zip on a game, or publish it once on GitHub and every copy of the launcher fetches it.
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, protocol, session, net } = require("electron");
const path = require("path"), fs = require("fs"), { spawn } = require("child_process");
const E = require("./engine.js"), G = require("./game-window.js");

app.setAppUserModelId("app.redcrows.games");
if (process.env.REDCROW_GAMES_DATA && !app.isPackaged) app.setPath("userData", path.join(process.env.REDCROW_GAMES_DATA, "app"));
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
protocol.registerSchemesAsPrivileged([
  { scheme: "game", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: "cover", privileges: { standard: true, secure: true } }
]);

const PKG = require("./package.json"), REPO = PKG.gamesRepo;
const DATA = app.getPath("userData");
const ROOT = process.env.REDCROW_GAMES_DATA && !app.isPackaged ? path.join(process.env.REDCROW_GAMES_DATA, "games") : path.join(process.env.LOCALAPPDATA || DATA, "Redcrow Games", "games");
const API = (!app.isPackaged && process.env.REDCROW_GAMES_API) || "https://api.github.com";
const TEMP = path.join(DATA, "downloads"), COVERS = path.join(DATA, "covers");
const lib = new E.Library(ROOT);

const load = (f, d) => { try { return Object.assign(d, JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"))); } catch { return d; } };
const save = (f, v) => { try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(path.join(DATA, f), JSON.stringify(v)); } catch {} };
const settings = load("settings.json", { auto: true, creator: false });
const cache = load("feed.json", { etag: "", releases: [] });
let feed = E.readFeed(cache.releases);
let win = null, checking = false, online = true, checkedAt = 0, selfUpd = "";
const jobs = new Map();      // id -> { what, p } while a game is being downloaded or installed
const errors = new Map();    // id -> what went wrong last
const running = new Map();   // id -> how many windows or programs of it are open

/* ---------- what the window shows ---------- */
const COVER_RE = /\.(png|jpe?g|webp|gif)$/i;
function coverOf(id, rec) {
  try { const own = fs.readdirSync(COVERS).find(f => f.replace(/\.\w+$/, "") === id); if (own) return path.join(COVERS, own); } catch {}
  const f = rec && rec.files.find(x => /^(cover|banner|poster)\.\w+$/i.test(x) && COVER_RE.test(x)); return f ? path.join(lib.dir(id), f) : "";
}
function state() {
  const have = new Map(lib.list().map(r => [r.id, r]));
  const games = [...new Set([...have.keys(), ...Object.keys(feed.games)])].map(id => {
    const r = have.get(id), f = feed.games[id], c = coverOf(id, r), job = jobs.get(id);
    let cover = ""; if (c) try { cover = `cover://${id}/?${Math.round(fs.statSync(c).mtimeMs)}`; } catch {}
    const upd = !!(r && f && E.verCmp(f.version, r.version) > 0);
    return { id, name: r ? r.name : f.name, version: r ? r.version : "", latest: f ? f.version : "", update: upd, installed: !!r, published: !!f, canStart: !!(r && r.entry),
      notes: (upd || !r ? f.notes : (f && f.version === r.version ? f.notes : r.notes)) || "", size: f ? f.size : 0, updated: r ? r.updated : f.date, cover, job: job ? { what: job.what, p: job.p } : null, error: errors.get(id) || "", running: running.has(id) };
  }).sort((a, b) => b.installed - a.installed || a.name.localeCompare(b.name));
  const l = feed.launcher && E.verCmp(feed.launcher.version, app.getVersion()) > 0 ? feed.launcher.version : "";
  return { games, checking, online, checkedAt, settings, launcher: { version: app.getVersion(), latest: l, busy: selfUpd } };
}
let sendAt = null;
function send() { if (sendAt) return; sendAt = setTimeout(() => { sendAt = null; if (win && !win.isDestroyed()) win.webContents.send("state", state()); }, 60); }

/* ---------- checking for updates ---------- */
async function check() {
  if (checking) return; checking = true; send();
  try {
    let all = [];
    for (let page = 1; page <= 5; page++) {
      const h = { Accept: "application/vnd.github+json", "User-Agent": "Redcrow-Games" }; if (page === 1 && cache.etag) h["If-None-Match"] = cache.etag;
      const r = await net.fetch(`${API}/repos/${REPO}/releases?per_page=100&page=${page}`, { headers: h, cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (r.status === 304) { all = null; break; }
      if (!r.ok) throw new Error("GitHub answered " + r.status);
      const list = await r.json(); all.push(...list); if (page === 1) cache.nextTag = r.headers.get("etag") || "";
      if (list.length < 100) break;
    }
    if (all) {
      // only what readFeed needs, and only our own tags
      cache.releases = all.filter(r => /^(game|launcher)-/.test(r.tag_name)).map(r => ({ tag_name: r.tag_name, name: r.name, body: r.body, draft: r.draft, published_at: r.published_at, assets: (r.assets || []).map(a => ({ name: a.name, size: a.size, digest: a.digest, state: a.state, browser_download_url: a.browser_download_url })) }));
      cache.etag = cache.nextTag; delete cache.nextTag; save("feed.json", cache); feed = E.readFeed(cache.releases);
    }
    online = true; checkedAt = Date.now();
  } catch { online = false; }
  checking = false; send();
  if (settings.auto) for (const g of state().games) if (g.update && !g.running && !g.job) await get(g.id);
}

/* ---------- installing ---------- */
async function job(id, what, fn) {
  if (jobs.has(id)) return false;
  if (running.has(id)) { errors.set(id, "Close the game first, then update."); send(); return false; }
  const j = { what, p: 0 }; jobs.set(id, j); errors.delete(id); send();
  try { await fn((w, p) => { j.what = w; j.p = p; send(); }); return true; }
  catch (e) { errors.set(id, e.code === "ENOSPC" ? "Your drive is full. Free up some space and try again." : String(e.message || e)); return false; }
  finally { jobs.delete(id); send(); }
}
const get = id => {
  const f = feed.games[id]; if (!f) return false;
  return job(id, "Downloading", async tell => {
    fs.mkdirSync(TEMP, { recursive: true }); const zip = path.join(TEMP, id + ".zip");
    try {
      await E.download((u, o) => net.fetch(u, o), f, zip, p => tell("Downloading", p));
      await lib.install({ id, name: f.name, version: f.version, notes: f.notes, source: "online", src: zip, onProgress: p => tell("Installing", p) });
    } finally { fs.rmSync(zip, { force: true }); }
  });
};
// a zip, folder or .html from this PC: a new game, or the next version of one you have
function look(file) {
  const isDir = fs.statSync(file).isDirectory();
  if (!isDir && !/\.(zip|html?|exe)$/i.test(file)) throw new Error("Drop a .zip, a folder, an .html or an .exe.");
  const name = E.niceName(file), id = E.slug(name), games = lib.list();
  const squash = s => s.replace(/-/g, ""), hit = games.find(g => squash(g.id) === squash(id)) || null;
  return { file, name, base: path.basename(file), match: hit ? hit.id : "", games: games.map(g => ({ id: g.id, name: g.name, version: g.version, next: E.verNext(g.version) })) };
}
async function addFile({ file, id, name, version }) {
  if (!E.VER_RE.test(version || "")) throw new Error("Versions look like 1.0.0.");
  if (!id) {
    name = String(name || "").trim().slice(0, 60); id = E.slug(name);
    if (!id) throw new Error("Give the game a name with letters or numbers in it.");
    if (lib.get(id)) throw new Error("You already have a game called " + lib.get(id).name + ". Choose it to update it.");
  } else name = lib.get(id).name;
  const ok = await job(id, "Installing", tell => lib.install({ id, name, version, source: "file", src: file, onProgress: p => tell("Installing", p) }));
  if (!ok) { const m = errors.get(id) || "Already working on that game."; if (!lib.get(id)) errors.delete(id); send(); throw new Error(m); }
  return id;
}

/* ---------- playing ---------- */
const started = id => { running.set(id, (running.get(id) || 0) + 1); send(); };
const ended = id => { const n = (running.get(id) || 1) - 1; if (n > 0) running.set(id, n); else { running.delete(id); if (settings.auto && state().games.some(g => g.id === id && g.update)) get(id); } send(); };
async function play(id) {
  const r = lib.get(id); if (!r || jobs.has(id)) return;
  errors.delete(id);
  const f = r.entry && E.inside(lib.dir(id), r.entry);
  if (!f || !fs.existsSync(f)) { errors.set(id, "The launcher doesn't know which file starts this game. Choose it with the ⋯ button."); return send(); }
  if (/\.html?$/i.test(f)) { if (!G.focus(id)) { started(id); G.open({ id, name: r.name, dir: lib.dir(id), entry: r.entry, icon: ICON, onClose: () => ended(id) }); } return; }
  if (running.has(id)) return;
  const cwd = path.dirname(f), opt = { cwd, detached: true, stdio: "ignore" };
  const [cmd, args] = /\.py$/i.test(f) ? [process.platform === "win32" ? "py" : "python3", [f]] : /\.(bat|cmd)$/i.test(f) ? ["cmd.exe", ["/d", "/c", path.basename(f)]] : [f, []];
  started(id);
  let over = false; const done = () => { if (!over) { over = true; ended(id); } };
  try {
    const p = spawn(cmd, args, opt); p.unref(); p.once("exit", done);
    p.once("error", async e => {
      done();
      if (/\.py$/i.test(f) && e.code === "ENOENT") errors.set(id, "This game needs Python. Install it from python.org, then press Play again.");
      else { const m = await shell.openPath(f); if (m) errors.set(id, "Windows couldn't start it: " + m); }   // e.g. one that asks for admin
      send();
    });
  } catch (e) { done(); errors.set(id, String(e.message || e)); send(); }
}

/* ---------- publishing: packs the game and opens GitHub's own page with everything filled in, so no password is kept here ---------- */
async function publish({ id, version, notes }) {
  const r = lib.get(id), f = feed.games[id];
  if (!r) throw new Error("That game isn't installed.");
  if (!E.VER_RE.test(version || "")) throw new Error("Versions look like 1.0.0.");
  if (f && E.verCmp(version, f.version) <= 0) throw new Error("Version " + f.version + " is already out. Use a higher number.");
  const dir = path.join(app.getPath("downloads"), "Redcrow Games"); fs.mkdirSync(dir, { recursive: true });
  const zip = await lib.pack(id, version, path.join(dir, `${id}-${version}.zip`));
  if (fs.statSync(zip).size >= 2 ** 31) { fs.rmSync(zip); throw new Error("GitHub only takes files under 2 GB."); }
  lib.set(id, { version, notes: String(notes || "").slice(0, 4000) });
  const q = new URLSearchParams({ tag: `game-${id}-v${version}`, title: `${r.name} ${version}`, body: String(notes || "").slice(0, 4000), prerelease: "1" });
  shell.showItemInFolder(zip); shell.openExternal(`https://github.com/${REPO}/releases/new?${q}`); send();
  return path.basename(zip);
}

/* ---------- the launcher's own updates ---------- */
async function updateSelf() {
  const l = feed.launcher; if (!l || selfUpd || !app.isPackaged) return;
  if (!l.sha256) { dialog.showErrorBox("Redcrow Games", "That update can't be verified, so it wasn't installed."); return; }
  selfUpd = "Downloading"; send();
  try {
    fs.mkdirSync(TEMP, { recursive: true }); const exe = path.join(TEMP, "Redcrow-Games-Setup.exe");
    await E.download((u, o) => net.fetch(u, o), l, exe);
    const p = spawn(exe, ["--updated", "/S", "--force-run"], { detached: true, stdio: "ignore" });
    await new Promise((ok, no) => { p.once("spawn", ok); p.once("error", no); }); p.unref(); app.quit();
  } catch (e) { selfUpd = ""; send(); dialog.showErrorBox("Redcrow Games", "The update didn't install: " + (e.message || e)); }
}

/* ---------- window ---------- */
const ICON = path.join(__dirname, "ui", "crow.png");
function openWindow() {
  if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return; }
  win = new BrowserWindow({ width: 1180, height: 760, minWidth: 760, minHeight: 520, backgroundColor: "#050506", icon: ICON, title: "Redcrow Games", show: false,
    titleBarStyle: "hidden", titleBarOverlay: { color: "#050506", symbolColor: "#a5a9b6", height: 40 }, webPreferences: { preload: path.join(__dirname, "preload.js") } });
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" })); win.webContents.on("will-navigate", e => e.preventDefault());
  win.loadFile(path.join(__dirname, "ui", "index.html"));
}
// only our own window may call these
const on = (ch, fn) => ipcMain.handle(ch, async (e, a) => { if (!win || e.sender !== win.webContents) return; try { return { ok: await fn(a) }; } catch (x) { return { error: String(x.message || x) }; } });
on("state", state); on("check", check); on("get", get); on("play", play); on("look", look); on("add", addFile); on("publish", publish); on("self", updateSelf);
on("set", ({ k, v }) => { if (k !== "auto" && k !== "creator") return; settings[k] = !!v; save("settings.json", settings); send(); if (k === "auto" && v) check(); });
on("pick", async kind => {
  const r = await dialog.showOpenDialog(win, kind === "folder" ? { properties: ["openDirectory"] } : { properties: ["openFile"], filters: [{ name: "Games", extensions: ["zip", "html", "htm", "exe"] }] });
  return r.canceled ? null : look(r.filePaths[0]);
});
on("folder", id => shell.openPath(lib.dir(id)));
on("entry", async id => {
  const dir = lib.dir(id), r = await dialog.showOpenDialog(win, { title: "Which file starts the game?", defaultPath: dir, properties: ["openFile"], filters: [{ name: "Games", extensions: ["exe", "html", "htm", "bat", "cmd", "py"] }] });
  if (r.canceled) return;
  const rel = path.relative(dir, r.filePaths[0]).replace(/\\/g, "/"); if (!E.inside(dir, rel)) throw new Error("Pick a file inside the game's own folder.");
  lib.set(id, { entry: rel }); errors.delete(id); send();
});
on("cover", async id => {
  lib.dir(id); const r = await dialog.showOpenDialog(win, { title: "Choose a picture", properties: ["openFile"], filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
  if (r.canceled) return;
  fs.mkdirSync(COVERS, { recursive: true });
  for (const f of fs.readdirSync(COVERS)) if (f.replace(/\.\w+$/, "") === id) fs.rmSync(path.join(COVERS, f));
  fs.copyFileSync(r.filePaths[0], path.join(COVERS, id + path.extname(r.filePaths[0]).toLowerCase())); send();
});
on("remove", async id => {
  const r = lib.get(id); if (!r) return; if (running.has(id) || jobs.has(id)) throw new Error("Close the game first.");
  const a = await dialog.showMessageBox(win, { type: "warning", message: `Remove ${r.name}?`, detail: "Its folder goes to the Recycle Bin, including any saves inside it.", buttons: ["Remove", "Cancel"], defaultId: 1, cancelId: 1, noLink: true });
  if (a.response === 0) { await shell.trashItem(lib.dir(id)); errors.delete(id); send(); }
});

app.on("second-instance", openWindow);
app.on("window-all-closed", () => app.quit());
app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.protocol.handle("cover", q => { const id = new URL(q.url).hostname; const f = E.ID_RE.test(id) && coverOf(id, lib.get(id)); return f ? G.serve(f, q) : new Response("", { status: 404 }); });
  session.defaultSession.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  await lib.recover();
  fs.rmSync(TEMP, { recursive: true, force: true });
  openWindow(); check(); setInterval(check, 3 * 3600000);
});
