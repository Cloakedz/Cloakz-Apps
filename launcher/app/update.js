/* The launcher keeps itself up to date the way Dusk does. This is Dusk's updater with its own address and download folder.
   1. Looks at cloakz.dev/apps.json (or the copy on GitHub when the site can't be reached) for its newest version.
   2. Downloads the installer quietly and checks its size and SHA-256 against that list. A file that doesn't match is thrown away.
   3. Installs silently when you quit the app. If the PC was switched off instead, the update goes in the next time you
      open the app: a small progress window, then the app opens by itself.
   Settings, sign-ins and saved files are in your AppData folder and are never touched. */
const { app, net } = require("electron");
const path = require("path"), fs = require("fs"), os = require("os"), crypto = require("crypto"), { spawn } = require("child_process");

const SITE = require("./package.json").updates;
const GITHUB = "https://raw.githubusercontent.com/Cloakedz/Cloakz-Apps/main/cloakz/public/apps.json";
const DIR = path.join(process.env.CLOAKZ_HOME || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Cloakz", "Launcher"), "updates");
const MAX_TRIES = 3;   // an installer that keeps failing isn't run for ever

const cmp = (a, b) => { const n = v => String(v).split(".").map(x => parseInt(x, 10) || 0), x = n(a), y = n(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const write = (f, j) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + ".tmp", JSON.stringify(j)); fs.renameSync(f + ".tmp", f); };
const note = (id, m) => { try { fs.mkdirSync(DIR, { recursive: true }); const f = path.join(DIR, "updates.log"); if (fs.existsSync(f) && fs.statSync(f).size > 200000) fs.unlinkSync(f); fs.appendFileSync(f, new Date().toISOString() + " " + id + ": " + m + "\n"); } catch {} };

// the newest version of every app: { id: { version, url, size, sha256 } }
async function feed() {
  let last;
  for (const u of [SITE + "/apps.json", GITHUB]) {
    try {
      const r = await net.fetch(u + "?t=" + Date.now(), { headers: { "Cache-Control": "no-cache" } });
      if (!r.ok) throw new Error("status " + r.status);
      const out = {};
      for (const a of (await r.json()).apps || []) if (a && a.id && a.version && /^[\w. -]+\.exe$/i.test(a.file || "")) out[a.id] = { version: String(a.version), url: SITE + "/dl/" + encodeURIComponent(a.file), size: a.size || 0, sha256: String(a.sha256 || "").toLowerCase() };
      if (Object.keys(out).length) return out;
      throw new Error("empty list");
    } catch (e) { last = e; }
  }
  throw last;
}

function good(file, f) {   // the file on disk is exactly the one the list describes
  try {
    const size = fs.statSync(file).size;
    if (size < 1e6 || (f.size && size !== f.size)) return false;
    if (!f.sha256) return true;
    const h = crypto.createHash("sha256"), fd = fs.openSync(file, "r"), b = Buffer.allocUnsafe(1 << 20);
    try { for (let n; (n = fs.readSync(fd, b, 0, b.length, null)) > 0;) h.update(b.subarray(0, n)); } finally { fs.closeSync(fd); }
    return h.digest("hex") === f.sha256;
  } catch { return false; }
}

// downloads an installer once (Dusk and the app itself share the same folder) and returns its path
async function fetchInstaller(id, f) {
  const file = path.join(DIR, id + "-Setup-" + f.version + ".exe");
  if (good(file, f)) return file;
  fs.mkdirSync(DIR, { recursive: true });
  const part = file + "." + process.pid + ".part";
  try {
    const d = await net.fetch(f.url);
    if (!d.ok || !d.body) throw new Error("download " + d.status);
    const out = fs.createWriteStream(part), rd = d.body.getReader();
    const failed = new Promise((_, rej) => out.once("error", rej)); failed.catch(() => {});
    for (;;) { const { done, value } = await rd.read(); if (done) break; if (!out.write(Buffer.from(value))) await Promise.race([failed, new Promise(x => out.once("drain", x))]); }
    await Promise.race([failed, new Promise(x => out.end(x))]);
    if (!good(part, f)) throw new Error("the download doesn't match the list, thrown away");
    fs.renameSync(part, file);
  } finally { try { fs.unlinkSync(part); } catch {} }
  for (const o of fs.readdirSync(DIR)) if (o.startsWith(id + "-Setup-") && path.join(DIR, o) !== file) { try { fs.unlinkSync(path.join(DIR, o)); } catch {} }
  note(id, "downloaded " + f.version);
  return file;
}

// quiet: no window at all. Otherwise a progress window that closes by itself. open: starts the app again afterwards.
// The installer waits for the app to close before it touches anything.
function run(file, { quiet, open, hidden } = {}) {
  const args = [quiet ? "/S" : "", "/UPDATE", open ? "/OPEN" : "", hidden ? "/HIDDEN" : "", "/D=" + path.dirname(process.execPath)].filter(Boolean);   // /D goes last and without quotes
  const p = spawn(file, args, { detached: true, stdio: "ignore", cwd: DIR, windowsVerbatimArguments: true });
  p.on("error", () => {}); p.unref();
  return p;
}

/* Called once, right after the app's single-instance check. Returns { updating } : when it's true, the installer has
   just been started and the app should stop there. */
function selfUpdate({ id, auto = () => true }) {   // auto: a switch that turns updating by itself off
  const STATE = path.join(DIR, id + ".json");
  const mine = require(path.join(app.getAppPath(), "package.json"));
  let ready = null, busy = false, installing = false;   // ready: { version, file, size, sha256, tries, opened }
  const forget = () => { if (ready) { try { fs.unlinkSync(ready.file); } catch {} } ready = null; try { fs.unlinkSync(STATE); } catch {} };
  try { ready = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch {}
  if (ready && (!ready.file || !fs.existsSync(ready.file) || cmp(ready.version, mine.version) <= 0)) { if (cmp(ready.version || "0", mine.version) === 0) note(id, "now on " + mine.version); forget(); }
  const able = app.isPackaged && process.platform === "win32" && mine.edition !== "own";   // "own": a private build, updated by hand

  function install(o) {
    if (!ready || installing) return false;
    if ((ready.tries || 0) >= MAX_TRIES || !good(ready.file, ready)) { note(id, "skipped " + ready.version + " (" + ((ready.tries || 0) >= MAX_TRIES ? "it failed " + ready.tries + " times" : "the file changed") + ")"); if ((ready.tries || 0) < MAX_TRIES) forget(); return false; }
    try { ready.tries = (ready.tries || 0) + 1; write(STATE, ready); run(ready.file, o); installing = true; note(id, "installing " + ready.version); return true; }
    catch (e) { note(id, "install failed: " + (e && e.message)); return false; }
  }
  async function check() {
    if (busy || !able) return { ready };
    busy = true; let err = "";
    try {
      const f = (await feed())[id];
      if (f && cmp(f.version, mine.version) > 0 && !(ready && ready.version === f.version && fs.existsSync(ready.file))) {
        const file = await fetchInstaller(id, f);
        ready = { version: f.version, file, size: f.size, sha256: f.sha256, tries: 0 };
        write(STATE, ready);
      }
    } catch (e) { err = String((e && e.message) || e); note(id, "check failed: " + err); }
    finally { busy = false; }
    return { ready, err };
  }

  // left over from last time (the PC was switched off before the app was quit): goes in now, once, then the app opens
  if (able && auto() && ready && !ready.opened && app.hasSingleInstanceLock()) {
    const args = process.argv.slice(1).filter(a => a !== "--hidden"), hidden = process.argv.includes("--hidden");
    if (!args.length) {
      ready.opened = true;
      if (install({ quiet: hidden, open: true, hidden })) { app.exit(0); return { updating: true }; }
    }
  }
  app.on("will-quit", () => { if (able && auto() && app.hasSingleInstanceLock()) install({ quiet: true }); });
  app.whenReady().then(() => { const go = () => { if (auto()) check(); }; setTimeout(go, 20000); setInterval(go, 3 * 3600e3); });
  return { updating: false, check, install, ready: () => ready };
}

module.exports = Object.assign(selfUpdate, { feed, fetchInstaller, run, cmp, DIR });
