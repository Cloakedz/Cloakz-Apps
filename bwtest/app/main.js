// Blackwall: a small tabbed web browser in the Sothis style. Everything it keeps (sign-ins, history, bookmarks,
// settings) stays in %APPDATA%\Blackwall on this PC.
const { app, BrowserWindow, ipcMain, session, Menu, clipboard, shell, nativeImage, dialog, webContents } = require("electron");
const path = require("path"), fs = require("fs");

app.setAppUserModelId("Blackwall");
// No process cap or page memory ceiling: capping processes made unrelated tabs share one, so a heavy page lagged
// (or crashed) every tab in it, and a 1 GB memory cap crashed YouTube and Google Docs. Sleeping tabs keep memory down.
app.commandLine.appendSwitch("disable-features", "BackForwardCache,SpareRendererForSitePerProcess");
// crash dumps stay on this PC (%APPDATA%\Blackwall\Crashpad); nothing is uploaded
try { require("electron").crashReporter.start({ uploadToServer: false }); } catch {}
// your data folder is %APPDATA%\Blackwall; it was "Sothis Browser" before the rename, so that one moves over (sign-ins, tabs, bookmarks)
{
  const OLD = path.join(app.getPath("appData"), "Sothis Browser"), NEW = path.join(app.getPath("appData"), "Blackwall");
  let use = NEW;
  try { if (fs.existsSync(OLD) && !fs.existsSync(NEW)) fs.renameSync(OLD, NEW); } catch { if (fs.existsSync(OLD) && !fs.existsSync(NEW)) use = OLD; }
  app.setPath("userData", use);
}
if (!app.requestSingleInstanceLock()) { app.quit(); return; }
// keeps itself up to date from redcrows.app: downloads quietly, installs when you quit (redcrow-update.js)
const selfUpd = require("./redcrow-update")({ id: "blackwall" });
if (selfUpd.updating) return;

const DATA = app.getPath("userData");
const SET_FILE = path.join(DATA, "settings.json");
let settings = {}; try { settings = JSON.parse(fs.readFileSync(SET_FILE, "utf8")) || {}; } catch {}
// force dark: darkens pages that only have a light theme (needs a restart to change). It's applied to each page's
// tab below, not app-wide, so Blackwall's own window (the red logo) is never recoloured.
const DARK_AT_START = !!settings.forceDark;
const saveSettings = () => { try { fs.writeFileSync(SET_FILE, JSON.stringify(settings, null, 1)); } catch {} };

// the current Chrome version (155 is stable in Dec 2026; a new one every 4 weeks), never lower than the engine. Google turns
// away browsers it thinks are out of date; Twitch and Xbox still get the engine's real version (honestSite below).
const CHROME_MAJOR = String(Math.max(+process.versions.chrome.split(".")[0] || 0, 155 + Math.floor((Date.now() - Date.UTC(2026, 10, 10)) / (28 * 864e5))));
const CHROME_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
app.userAgentFallback = CHROME_UA;
// Google's sign-in refuses embedded Chrome ("This browser or app may not be secure") but lets Firefox in, so on its
// sign-in pages Blackwall is Firefox all the way through (same as ✞'s browser tab, where this has worked for ages).
// Firefox ships every 2 weeks now (161 came out 24 Nov 2026); the old 4-week count had fallen behind.
const FIREFOX_MAJOR = Math.max(161, 161 + Math.floor((Date.now() - Date.UTC(2026, 10, 24)) / (14 * 864e5)));
const FIREFOX_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${FIREFOX_MAJOR}.0) Gecko/20100101 Firefox/${FIREFOX_MAJOR}.0`;
const GOOGLE_SIGNIN = /^https?:\/\/accounts\.(google|youtube)\.com(\/|$)/i;
// on those pages, hide the Chrome-only parts Google compares the name tag with
const FIREFOX_PAGE = `(() => { if (!/^accounts\\.(google|youtube)\\.com$/.test(location.hostname)) return;
  try { Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined, configurable: true }); } catch (e) {}
  try { Object.defineProperty(Navigator.prototype, "vendor", { get: () => "", configurable: true }); } catch (e) {}
  try { Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false, configurable: true }); } catch (e) {}
  try { delete window.chrome; Object.defineProperty(window, "chrome", { get: () => undefined, configurable: true }); } catch (e) {}
})();`;

/* ---------- ad and tracker blocking ---------- */
const AD_BUILTIN = ["doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com", "pagead2.googlesyndication.com", "googletagservices.com",
  "google-analytics.com", "adnxs.com", "adsrvr.org", "advertising.com", "amazon-adsystem.com", "taboola.com", "outbrain.com", "criteo.com", "criteo.net", "pubmatic.com",
  "rubiconproject.com", "openx.net", "casalemedia.com", "smartadserver.com", "moatads.com", "scorecardresearch.com", "quantserve.com", "adform.net", "yieldmo.com",
  "sharethrough.com", "teads.tv", "media.net", "zedo.com", "propellerads.com", "popads.net", "popcash.net", "adcash.com", "exoclick.com", "juicyads.com",
  "trafficjunky.net", "mgid.com", "revcontent.com", "adroll.com", "bidswitch.net", "33across.com", "indexww.com", "lijit.com", "sovrn.com", "contextweb.com",
  "spotxchange.com", "spotx.tv", "springserve.com", "unrulymedia.com", "yieldlab.net", "adition.com", "adsafeprotected.com", "doubleverify.com", "imasdk.googleapis.com",
  "ads.yahoo.com", "ads.twitter.com", "ads-twitter.com", "static.ads-twitter.com", "ads.linkedin.com", "adsymptotic.com", "hotjar.com", "mouseflow.com", "zergnet.com",
  "onclickads.net", "onclkds.com", "adsterra.com", "hilltopads.net", "clickadu.com", "admaven.com", "a-ads.com", "coinzilla.com", "bitmedia.io", "ad.plus", "adskeeper.com"];
let adHosts = new Set(AD_BUILTIN);
// the ones that follow you around (analytics, session recording, data brokers) rather than show ads
const TRACK_RX = /(analytics|metric|telemetry|stats|track|pixel|beacon|collect|insight|hotjar|mouseflow|scorecardresearch|quantserve|quantcount|moatads|doubleverify|adsafeprotected|chartbeat|newrelic|nr-data|segment|mixpanel|amplitude|heap|fullstory|clarity|bluekai|demdex|omtrdc|krxd|rlcdn|bounceexchange|tapad|crwdcntrl|agkn|exelator|addthis|sharethis|optimizely|branch\.io|appsflyer|adjust\.com|kochava)/i;
const isTracker = h => TRACK_RX.test(h);
const adCounts = new Map();
function adIsBlocked(host) { for (let h = host; h && h.includes("."); h = h.slice(h.indexOf(".") + 1)) if (adHosts.has(h)) return true; return false; }
async function adLoad() {
  const f = path.join(DATA, "adblock-hosts.txt");
  const use = txt => { const set = new Set(AD_BUILTIN); for (const l of String(txt).split(/\r?\n/)) { const h = l.trim().toLowerCase(); if (h && !h.startsWith("#") && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) set.add(h); } if (set.size > AD_BUILTIN.length) adHosts = set; };
  try { use(fs.readFileSync(f, "utf8")); } catch {}
  try {
    const st = fs.existsSync(f) ? fs.statSync(f) : null;
    if (st && Date.now() - st.mtimeMs < 3 * 864e5) return;
    const { net } = require("electron");
    const r = await net.fetch("https://pgl.yoyo.org/adservers/serverlist.php?hostformat=nohtml&showintro=0&mimetype=plaintext");
    if (r.ok) { const t = await r.text(); if (t.length > 1000) { fs.writeFileSync(f, t); use(t); } }
  } catch {}
}

// The full filter lists (EasyList + EasyPrivacy): many more ad and tracker servers, rules for single adverts on
// otherwise fine servers, and rules that hide the empty boxes ads leave behind. See adblock.js.
const filters = new (require("./adblock").Engine)();
function filtersLoad() {
  const { net } = require("electron");
  return filters.load(DATA, u => net.fetch(u).then(r => r.ok ? r.text() : ""), info => sendAll("ad:info", info)).catch(() => {});
}
const shieldOn = host => settings.adBlock !== false && !(settings.adAllow || []).includes(String(host || "").replace(/^www\./, ""));
// CSS that hides the leftover ad boxes on a page ("" when the shield is off there)
function shieldCss(url) { let h = ""; try { const x = new URL(url); if (!/^https?:$/.test(x.protocol)) return ""; h = x.hostname.toLowerCase(); } catch { return ""; } return shieldOn(h) ? filters.cssFor(h) : ""; }
const YT_ADS = require("./adblock").YT_ADS;   // YouTube's adverts need their own handling (see adblock.js)
const { TW_ADS, TW_WORKER, isTwitchPlayerWorker } = require("./adblock");

/* ---------- site permissions ---------- */
const siteOf = u => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, "") : ""; } catch { return ""; } };
function permKinds(perm, det) {
  if (perm === "media") { const t = (det && det.mediaTypes) || []; const out = []; if (!t.length || t.includes("video")) out.push("camera"); if (!t.length || t.includes("audio")) out.push("mic"); return out; }
  if (perm === "geolocation") return ["location"];
  if (perm === "notifications") return ["notifications"];
  return [];
}
const permGet = (site, k) => ((settings.perms || {})[site] || {})[k] || "ask";
function permSet(site, k, v) { settings.perms = settings.perms || {}; const p = settings.perms[site] = settings.perms[site] || {}; if (v === "ask") delete p[k]; else p[k] = v; if (!Object.keys(p).length) delete settings.perms[site]; saveSettings(); }
let permSeq = 0; const permWait = new Map();

let win = null;   // the main window (its tabs are the ones remembered); tabs dragged out get windows of their own
// (Nov 30 2026: the new B logo is blackwall-c.ico (no background), a new file name so Windows doesn't reuse its saved copy of the old icon)
// Windows picks the taskbar icon from the Start menu shortcut that carries this app's ID. The engine makes one of its own
// for notifications ("Electron"), with no icon, so the taskbar showed the engine's default atom. Give that shortcut, and
// Blackwall's own, the Blackwall icon and ID. Checked at every start; only written when something is off.
function fixShortcuts() {
  if (process.platform !== "win32") return;
  try {
    const ico = [path.join(path.dirname(process.execPath), "blackwall-f.ico"), path.join(path.dirname(process.execPath), "blackwall-e.ico"), path.join(path.dirname(process.execPath), "blackwall-d.ico"), path.join(path.dirname(process.execPath), "blackwall-c.ico"), path.join(path.dirname(process.execPath), "blackwall-b.ico"), path.join(path.dirname(process.execPath), "blackwall.ico"), path.join(__dirname, "assets", "blackwall.ico")].find(f => fs.existsSync(f)); if (!ico) return;
    const dir = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs");
    for (const n of ["Electron.lnk", "Blackwall.lnk"]) {
      const f = path.join(dir, n); if (!fs.existsSync(f)) continue;
      let cur = null; try { cur = shell.readShortcutLink(f); } catch { continue; }
      if (!cur || path.resolve(cur.target || "").toLowerCase() !== process.execPath.toLowerCase()) continue;   // someone else's shortcut
      if (path.resolve(cur.icon || "").toLowerCase() === ico.toLowerCase() && cur.appUserModelId === "Blackwall") continue;
      try { shell.writeShortcutLink(f, "update", { target: process.execPath, icon: ico, iconIndex: 0, appUserModelId: "Blackwall", description: "Blackwall" }); } catch {}
    }
  } catch {}
}
const wins = new Set();
// Only Blackwall's own window may use the app's controls (open files, change settings, restart...). A web page never
// gets them: every request is checked to come from the top frame of one of Blackwall's windows, loaded from its own files.
const fromUi = e => { try { const f = e.senderFrame; if (!f || f.parent || !/^file:/i.test(f.url)) return false; for (const w of wins) if (!w.isDestroyed() && w.webContents === e.sender) return true; } catch {} return false; };
// the untouched IPC calls, kept for the Chrome extensions support: extensions talk from their own pages, which the check below would turn away (they do their own checks)
const ipcRaw = { handle: ipcMain.handle.bind(ipcMain), on: ipcMain.on.bind(ipcMain) };
for (const k of ["handle", "on"]) { const orig = ipcMain[k].bind(ipcMain); ipcMain[k] = (ch, fn) => orig(ch, (e, ...a) => fromUi(e) ? fn(e, ...a) : undefined); }
// Only completed downloads from this run have actions in the Downloads panel.
const dlFiles = new Map();   // download id: { file, size, at }
/* Relic sorts Downloads: installers go to Installers, zips to Archives, pictures to Pictures and so on. This finds where a
   download is now: Relic's own list of moves first, then any folder inside Downloads. The size has to match, so a
   different file with the same name is never opened by mistake. */
async function dlWhere(rec) {
  const same = async f => { try { const s = await fs.promises.stat(f); return s.isFile() && (!rec.size || s.size === rec.size); } catch { return false; } };
  const key = f => path.resolve(String(f)).toLowerCase();
  let moves = []; try { moves = JSON.parse(await fs.promises.readFile(path.join(app.getPath("appData"), "Relic", "moves.json"), "utf8")); } catch {}
  if (Array.isArray(moves)) {
    let at = rec.file, moved = false;
    for (const m of moves.filter(m => m && m.from && m.to && m.at >= rec.at - 2000).sort((a, b) => a.at - b.at)) if (key(m.from) === key(at) && (!rec.size || m.size === rec.size)) { at = m.to; moved = true; }
    if (moved && await same(at)) return at;
  }
  if (await same(rec.file)) return rec.file;
  const root = path.dirname(rec.file), ext = path.extname(rec.file), base = path.basename(rec.file, ext);
  try {
    for (const d of await fs.promises.readdir(root, { withFileTypes: true })) if (d.isDirectory())
      for (const n of ["", " (2)", " (3)", " (4)"]) { const f = path.join(root, d.name, base + n + ext); if (await same(f)) return f; }
  } catch {}
  return "";
}
async function downloadAction(action, id) {
  const folder = action === "folder";
  let file = folder ? app.getPath("downloads") : "";
  if (!folder) {
    const rec = dlFiles.get(id);
    if (!rec) return { error: "This download is unavailable. Check the Downloads folder." };
    file = await dlWhere(rec);
    if (!file) { await new Promise(r => setTimeout(r, 900)); file = await dlWhere(rec); }   // Relic may be moving it right now
    if (!file) return { error: "File not found. It may have been renamed or deleted." };
  }
  try {
    const info = await fs.promises.stat(file);
    if (folder ? !info.isDirectory() : !info.isFile()) return { error: "The saved location has changed." };
    if (action === "show") {
      shell.showItemInFolder(file);
    } else {
      const error = await shell.openPath(file);
      if (error) return { error: folder ? "Windows couldn’t open Downloads. " + error : "Windows couldn’t open the file. " + error };
    }
    return { ok: true };
  } catch (err) {
    if (err.code === "ENOENT") return { error: folder ? "The Downloads folder is missing." : "File not found. It may have been moved or deleted." };
    return { error: folder ? "Couldn’t access the Downloads folder." : "Couldn’t access the file. Check its permissions." };
  }
}
const sendWc = (wc, ch, d) => { try { if (wc && !wc.isDestroyed()) wc.send(ch, d); } catch {} };
const send = (ch, d) => { if (win && !win.isDestroyed()) sendWc(win.webContents, ch, d); };
const sendAll = (ch, d) => { for (const w of wins) if (!w.isDestroyed()) sendWc(w.webContents, ch, d); };
// a page's messages go to the window its tab is in
const hostOf = c => (c && !c.isDestroyed() && c.hostWebContents) || (win && !win.isDestroyed() ? win.webContents : null);

function setupSession() {
  const ses = session.fromPartition("persist:web");
  ses.setUserAgent(CHROME_UA);
  ses.webRequest.onBeforeSendHeaders({ urls: ["*://accounts.google.com/*", "*://accounts.youtube.com/*", "*://*.twitch.tv/*", "*://*.twitchcdn.net/*"] }, (d, cb) => {
    // Twitch always hears the engine's real version, also from background workers and on the very first page
    if (/^https?:\/\/([^/]*\.)?twitch(\.tv|cdn\.net)\//i.test(d.url)) {
      const t = d.requestHeaders || {};
      for (const k of Object.keys(t)) if (/^user-agent$/i.test(k)) t[k] = String(t[k]).replace(/Chrome\/\d+/, "Chrome/" + process.versions.chrome.split(".")[0]);
      return cb({ requestHeaders: t });
    }
    const h = Object.assign({}, d.requestHeaders);
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    h["User-Agent"] = FIREFOX_UA;
    cb({ requestHeaders: h });
  });
  // camera, microphone, location and notifications: asked per site, and your answer is kept (change it from the lock in the address bar)
  ses.setPermissionRequestHandler((wc, perm, cb, det) => {
    // mediaKeySystem: protected video (Prime Video, Netflix, Crunchyroll); Chrome allows it without asking too
    if (["fullscreen", "clipboard-sanitized-write", "pointerLock", "keyboardLock", "mediaKeySystem"].includes(perm)) return cb(true);
    const kinds = permKinds(perm, det); if (!kinds.length) return cb(false);
    const site = siteOf((det && det.requestingUrl) || (wc && wc.getURL()));
    if (!site) return cb(false);
    const got = kinds.map(k => permGet(site, k));
    if (got.includes("block")) return cb(false);
    if (got.every(v => v === "allow")) return cb(true);
    const id = ++permSeq; permWait.set(id, { cb, site, kinds });
    sendWc(hostOf(wc), "perm:ask", { id, site, kinds });
  });
  ses.setPermissionCheckHandler((wc, perm, origin, det) => {
    if (["fullscreen", "clipboard-sanitized-write", "pointerLock", "keyboardLock"].includes(perm)) return true;
    // things no page gets without asking, and Blackwall has no way to ask for yet: reading the clipboard, USB and other devices, screen capture...
    if (["clipboard-read", "hid", "serial", "usb", "midi", "midiSysex", "idle-detection", "window-management", "display-capture", "speaker-selection", "fileSystem", "openExternal", "local-fonts"].includes(perm)) return false;
    const kinds = permKinds(perm, det || {}); if (!kinds.length) return perm !== "notifications" && perm !== "geolocation" && perm !== "media";
    const site = siteOf(origin || (wc && wc.getURL()));
    return !!site && kinds.every(k => permGet(site, k) === "allow");
  });
  ses.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (d, cb) => {
    if (settings.adBlock === false || d.resourceType === "mainFrame") return cb({});
    let host = ""; try { host = new URL(d.url).hostname.toLowerCase(); } catch { return cb({}); }
    let page = "", pageHost = "";
    if (d.webContentsId) { try { const w = webContents.fromId(d.webContentsId); pageHost = w ? new URL(w.getURL()).hostname.toLowerCase() : ""; page = pageHost.replace(/^www\./, ""); } catch {} }
    if (page && (settings.adAllow || []).includes(page)) return cb({});   // you turned the shield off for this site
    // Google's sign-in pages run a security check that needs every one of its own requests; a blocked one makes it
    // decide the browser "may not be secure". Nothing is blocked while you're signing in.
    if (/^accounts\.(google|youtube)\.com$/.test(pageHost)) return cb({});
    let hit = adIsBlocked(host) ? { tracker: isTracker(host) } : null;
    // a filter list's "let this through here" beats the built-in list too (Crunchyroll's player needs Google's ad library)
    if (hit) { try { if (filters.allowed(d.url, d.resourceType, pageHost)) hit = null; } catch {} if (!hit) return cb({}); }
    if (!hit) { try { hit = filters.match(d.url, d.resourceType, pageHost); } catch { hit = null; } }
    if (!hit) return cb({});
    if (d.webContentsId) { const n = (adCounts.get(d.webContentsId) || 0) + 1; adCounts.set(d.webContentsId, n); sendWc(hostOf(webContents.fromId(d.webContentsId)), "web:blocked", { id: d.webContentsId, n, host, tracker: !!hit.tracker || isTracker(host) }); }
    cb({ cancel: true });
  });
  // downloads go straight to your Downloads folder, with progress in the downloads list
  ses.on("will-download", (_e, item, wc) => {
    const to = hostOf(wc);
    const dir = app.getPath("downloads");
    let name = item.getFilename() || "download", file = path.join(dir, name), n = 1;
    while (fs.existsSync(file)) { const ext = path.extname(name); file = path.join(dir, path.basename(name, ext) + " (" + n++ + ")" + ext); }
    item.setSavePath(file);
    const id = Date.now() + Math.random();
    const upd = state => { const d = { id, name: path.basename(file), file, state, got: item.getReceivedBytes(), total: item.getTotalBytes() }; if (to && !to.isDestroyed()) sendWc(to, "dl:update", d); else send("dl:update", d); };
    upd("progress");
    item.on("updated", (_e2, st) => upd(st === "interrupted" ? "interrupted" : "progress"));
    item.once("done", (_e2, st) => {
      if (st === "completed") {
        file = item.getSavePath() || file;
        const rec = { file, size: item.getReceivedBytes(), at: Date.now() }, dir0 = path.dirname(file);
        dlFiles.set(id, rec);
        const total = { id, name: path.basename(file), file, state: st, got: rec.size, total: rec.size };
        const look = left => setTimeout(async () => {
          const at = await dlWhere(rec).catch(() => "");
          if (at && path.dirname(at) !== dir0) { const d = Object.assign({}, total, { folder: path.basename(path.dirname(at)) }); if (to && !to.isDestroyed()) sendWc(to, "dl:update", d); else send("dl:update", d); }
          else if (left > 1) look(left - 1);
        }, 3000);
        look(20);   // Relic waits until a file has settled, so keep looking for a minute
      }
      upd(st);
    });
  });
  return ses;
}

/* ---------- blood-red sites: Twitch, Crunchyroll, Amazon and Prime Video have their brand colours swapped for red ---------- */
// which colours to swap on a page: p purple, o orange, y yellow, b blue ("" = leave the page alone). Runs in pages too.
// mine: your own choices from the shield menu ({ "site.com": true/false }), which win over the built-in list. "a" = every colour.
function bwTintPal(u, mine) {
  let x; try { x = new URL(u); } catch (e) { return ""; }
  if (!/^https?:$/.test(x.protocol)) return "";
  const h = x.hostname.toLowerCase(), is = d => h === d || h.endsWith("." + d);
  let pal = "";
  if (is("twitch.tv") || is("crunchyroll.com")) pal = "po";
  else if (is("primevideo.com")) pal = "boy";
  else if (is("aws.amazon.com")) pal = "";
  // Amazon's shop is orange and yellow; its Prime and Prime Video pages are blue
  else if (/(^|\.)amazon\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h)) pal = /^\/(gp\/video|prime-?video|amazon-video|amazonprime|gp\/prime|prime(\/|$))/i.test(x.pathname) ? "boy" : "oy";
  if (mine) for (let d = h; d && d.includes("."); d = d.slice(d.indexOf(".") + 1)) if (Object.prototype.hasOwnProperty.call(mine, d)) return mine[d] ? (pal || "a") : "";
  return pal;
}
// one CSS value in, the same value out with the palette's colours turned blood red (light/dark kept, so hover shades still differ)
function bwTintValue(v, pal = "po") {
  if (typeof v !== "string" || !v) return v;
  const toRed = (r, g, b, a) => {
    const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
    if (d < 0.02) return null;
    const s = d / (1 - Math.abs(2 * l - 1));
    let h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; h *= 60; if (h < 0) h += 360;
    const purple = pal.includes("p") && h >= 245 && h <= 300 && s >= 0.35 && l >= 0.12 && l <= 0.92;
    const orange = pal.includes("o") && h >= 12 && h <= 42 && s >= 0.55 && l >= 0.25 && l <= 0.85;
    const yellow = pal.includes("y") && h > 42 && h <= 56 && s >= 0.6 && l >= 0.3 && l <= 0.88;
    // Prime's blues run from cyan (#00a8e1) to deep royal (#0045a5, #143075); near-black navy backgrounds stay
    const blue = pal.includes("b") && h >= 186 && h <= 228 && s >= 0.5 && l >= 0.15 && l <= 0.85;
    // a site you made red yourself: every colour that isn't already red (greys, black and white stay)
    const any = pal.includes("a") && h > 14 && h < 340 && s >= 0.35 && l >= 0.15 && l <= 0.88;
    if (!purple && !orange && !yellow && !blue && !any) return null;
    // Amazon's orange and yellow buttons have black text: those reds stay light enough to read (about 4.5:1)
    const lift = pal.includes("y") && (orange || yellow);
    const L = lift ? Math.min(0.62, Math.max(0.55, l * 0.62)) : Math.min(0.6, Math.max(0.12, l * 0.62)), C = (1 - Math.abs(2 * L - 1)) * 0.88, X = C * (1 - Math.abs((356 / 60) % 2 - 1)), m = L - C / 2;
    const rr = Math.round((C + m) * 255), gg = Math.round(m * 255), bb = Math.round((X + m) * 255);
    if (a < 1) return "rgba(" + rr + ", " + gg + ", " + bb + ", " + (+a.toFixed(3)) + ")";
    return "#" + [rr, gg, bb].map(n => n.toString(16).padStart(2, "0")).join("");
  };
  const num = (x, max) => x.endsWith("%") ? parseFloat(x) * max / 100 : parseFloat(x);
  return v.replace(/#([0-9a-f]{3,8})\b|rgba?\(([^()]*)\)|hsla?\(([^()]*)\)/gi, (m, hex, rgb, hsl) => {
    let r, g, b, a = 1;
    if (hex) {
      if (![3, 4, 6, 8].includes(hex.length)) return m;
      const f = hex.length <= 4 ? hex.split("").map(c => c + c).join("") : hex;
      r = parseInt(f.slice(0, 2), 16); g = parseInt(f.slice(2, 4), 16); b = parseInt(f.slice(4, 6), 16); if (f.length === 8) a = parseInt(f.slice(6, 8), 16) / 255;
    } else if (rgb != null) {
      const p = rgb.split(/[\s,/]+/).filter(Boolean);
      if (p.length < 3 || !p.slice(0, 4).every(x => /^-?[\d.]+%?$/.test(x))) return m;
      r = num(p[0], 255); g = num(p[1], 255); b = num(p[2], 255); if (p[3] != null) a = num(p[3], 1);
    } else {
      const p = hsl.split(/[\s,/]+/).filter(Boolean); if (p.length < 3) return m;
      const h = parseFloat(p[0]), s = parseFloat(p[1]) / 100, l = parseFloat(p[2]) / 100;
      if ([h, s, l].some(isNaN)) return m; if (p[3] != null) a = num(p[3], 1);
      const C = (1 - Math.abs(2 * l - 1)) * s, X = C * (1 - Math.abs((h / 60) % 2 - 1)), mm = l - C / 2, k = Math.floor((((h % 360) + 360) % 360) / 60);
      const [R, G, B] = [[C, X, 0], [X, C, 0], [0, C, X], [0, X, C], [X, 0, C], [C, 0, X]][k];
      r = (R + mm) * 255; g = (G + mm) * 255; b = (B + mm) * 255;
    }
    if ([r, g, b, a].some(isNaN)) return m;
    return toRed(r, g, b, a) || m;
  });
}
// a whole stylesheet: only the declaration blocks are touched, never selectors (an id like #bad must stay as it is)
const bwTintSheet = (css, pal) => css.replace(/\{([^{}]*)\}/g, (_m, body) => "{" + bwTintValue(body, pal) + "}");
// in the page: style tags, styles added later by the site's scripts, inline styles and SVG colours
const tintPage = mine => `(() => {
  const bwPal = ${bwTintPal.toString()}, MINE = ${JSON.stringify(mine || {})};
  const palOf = u => bwPal(u, MINE);
  if (!palOf(location.href)) return;
  const tintV = ${bwTintValue.toString()};
  let palHref = "", pal = "";
  const tint = v => { if (location.href !== palHref) { palHref = location.href; pal = palOf(palHref); } return pal ? tintV(v, pal) : v; };
  const fixStyle = st => { for (let i = st.length - 1; i >= 0; i--) { const p = st[i], v = st.getPropertyValue(p); if (!v) continue; const n = tint(v); if (n !== v) st.setProperty(p, n, st.getPropertyPriority(p)); } };
  const seen = new WeakMap();
  const walk = rules => { for (const r of rules) { if (r.style) fixStyle(r.style); if (r.cssRules) walk(r.cssRules); } };
  const scan = () => {
    for (const s of [...document.styleSheets, ...(document.adoptedStyleSheets || [])]) {
      let rules; try { rules = s.cssRules; } catch (e) { continue; }
      if (!rules || seen.get(s) === rules.length) continue;
      walk(rules); seen.set(s, rules.length);
    }
  };
  const ATTRS = ["fill", "stroke", "stop-color"];
  const USERNAME = '[data-a-target="chat-message-username"], .chat-author__display_name, .chat-line__username';
  const fixEl = el => {
    if (el.nodeType !== 1) return;
    if (el.style && el.style.length && !(el.closest && el.closest(USERNAME))) fixStyle(el.style);   // chat names keep the colour people picked
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const n = tint(v); if (n !== v) el.setAttribute(a, n); } }
  };
  const fixTree = el => { if (el.nodeType !== 1) return; fixEl(el); if (el.querySelectorAll) el.querySelectorAll("[style],[fill],[stroke],[stop-color]").forEach(fixEl); };
  let t = 0; const soon = () => { if (!t) t = setTimeout(() => { t = 0; scan(); }, 60); };   // sheets already done are skipped, so this is cheap
  new MutationObserver(ms => { for (const m of ms) { if (m.type === "attributes") fixEl(m.target); else m.addedNodes.forEach(fixTree); } soon(); })
    .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", ...ATTRS] });
  // Amazon's blue Prime badge is a picture, not a colour: shift its hue to red
  if (/(^|\\.)amazon\\./i.test(location.hostname)) {
    const badge = () => { if (document.getElementById("bw-prime-red") || !document.documentElement) return; const st = document.createElement("style"); st.id = "bw-prime-red"; st.textContent = '[class*="a-icon-prime"], img[src*="prime-logo"], img[src*="Prime_Logo"], img[alt="Amazon Prime"] { filter: hue-rotate(160deg) saturate(1.6) brightness(.9) !important; }'; (document.head || document.documentElement).appendChild(st); };
    badge(); document.addEventListener("DOMContentLoaded", badge);
  }
  // Crunchyroll's loading circle (svg.loader__icon--… in their own stylesheet, color #ff640a) only shows for under a
  // second while a page starts, before the swap above gets to it: it's made red from the very first frame instead
  if (/(^|\\.)crunchyroll\\.com$/i.test(location.hostname)) {
    const red = tint("#ff640a");
    const css = '[class*="loader__icon"], svg[data-t="loading-state-icon"] { color: ' + red + ' !important; }';
    const put = () => { if (document.getElementById("bw-cr-spin")) return true; const root = document.head || document.documentElement; if (!root) return false; const st = document.createElement("style"); st.id = "bw-cr-spin"; st.textContent = css; root.appendChild(st); return true; };
    if (!put()) { const mo = new MutationObserver(() => { if (put()) mo.disconnect(); }); mo.observe(document, { childList: true, subtree: true }); }
  }
  // a stylesheet that just finished loading is swapped straight away, not on the next timer
  document.addEventListener("load", e => { if (e.target && e.target.tagName === "LINK") scan(); }, true);
  document.addEventListener("DOMContentLoaded", () => { scan(); if (document.body) fixTree(document.body); });
  // added after the page loaded (the video player's frame): catch up on what's already there
  if (document.readyState !== "loading" && document.body) fixTree(document.body);
  window.addEventListener("load", scan);
  setInterval(scan, 2000);
  scan();
})();`;

/* ---------- watching helpers: Crunchyroll/Prime Video skip intros and recaps; Twitch claims the points bonus ---------- */
// (auto-skipping credits to the next episode was removed: it pressed Next before episodes had finished)
// runs in pages (turned into text below); O says which helpers are on
function bwHelpers(O) {
  const host = location.hostname.toLowerCase();
  const tw = /(^|\.)twitch\.tv$/.test(host), cr = /(^|\.)crunchyroll\.com$/.test(host);
  const pv = /(^|\.)primevideo\.com$/.test(host), amz = /(^|\.)amazon\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host);
  if (!(tw && O.points) && !((cr || pv || amz) && O.intro)) return;
  const INTRO = /^skip (intro|recap|opening|previously|summary)\b/i;
  const last = new WeakMap();
  const shown = el => { const r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || el.disabled) return false; const s = getComputedStyle(el); return s.visibility !== "hidden" && s.display !== "none" && parseFloat(s.opacity) > 0.05; };
  // the same button is pressed at most once every 15 seconds
  const press = el => { const t = Date.now(); if (t - (last.get(el) || 0) < 15000) return; last.set(el, t); el.click(); };
  const words = el => String(el.getAttribute("aria-label") || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  setInterval(() => {
    const video = cr || pv || (amz && /^\/(gp\/video|prime-?video|amazon-video)/i.test(location.pathname));
    if (video && O.intro) {
      const v = [...document.querySelectorAll("video")].find(x => x.currentTime > 0 && !x.ended && x.readyState > 1);
      if (v) for (const el of document.querySelectorAll('button, [role="button"], a')) {
        const w = words(el); if (!w) continue;
        if (INTRO.test(w) && shown(el)) press(el);
      }
    }
    if (tw && O.points) {
      const b = document.querySelector('button[aria-label="Claim Bonus"], .claimable-bonus__icon');
      const btn = b && (b.closest("button") || b);
      if (btn && shown(btn)) press(btn);
    }
  }, 1000);
}
const helperOpts = () => ({ intro: settings.skipIntro !== false, points: settings.twitchPoints !== false });
const helperPage = o => "(" + bwHelpers.toString() + ")(" + JSON.stringify(o) + ");";

/* ---------- pop out: a "Pop out" button on any video you hover, on every site (picture in picture) ---------- */
// runs in pages (turned into text below)
function bwPopOut() {
  if (window.__bwPopOut || !document.pictureInPictureEnabled) return;
  window.__bwPopOut = true;
  const live = document.getElementsByTagName("video");
  let host = null, btn = null, lbl = null, cur = null, hideT = 0, frame = 0, px = 0, py = 0, deepAt = 0, deepVids = [];
  // players like Reddit's keep their video inside a shadow root; look there too, at most every 3 s
  const deep = () => {
    const t = Date.now(); if (t - deepAt < 3000) return deepVids;
    deepAt = t; deepVids = [];
    const walk = root => { for (const el of root.querySelectorAll("*")) if (el.shadowRoot) { deepVids.push(...el.shadowRoot.querySelectorAll("video")); walk(el.shadowRoot); } };
    try { walk(document); } catch {}
    return deepVids;
  };
  // the biggest loaded video under the pointer (player controls sit on top of it, so this goes by position)
  const under = (x, y) => {
    let best = null, area = 0;
    for (const v of [...live, ...deep()]) {
      if (!v.isConnected || v.readyState < 1) continue;
      const r = v.getBoundingClientRect();
      if (r.width < 200 || r.height < 112 || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (r.width * r.height > area) { best = v; area = r.width * r.height; }
    }
    return best;
  };
  const make = () => {
    host = document.createElement("div");
    host.style.cssText = "all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      button { position: fixed; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 8px; border-radius: 8px; cursor: pointer;
        font: 600 12px/1 "Segoe UI", system-ui, sans-serif; color: #f1f2f6; background: rgba(10, 10, 14, .84); border: 1px solid rgba(227, 25, 47, .6);
        box-shadow: 0 4px 14px rgba(0, 0, 0, .5); opacity: 0; pointer-events: none; transition: opacity .15s, box-shadow .15s, background .15s; }
      button.on { opacity: 1; pointer-events: auto; }
      button:hover { background: rgba(227, 25, 47, .9); box-shadow: 0 0 14px rgba(227, 25, 47, .7); }
      button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      svg { width: 15px; height: 15px; }
      @media (prefers-reduced-motion: reduce) { button { transition: none; } }
    </style><button type="button"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor" stroke="none"/></svg><span>Pop out</span></button>`;
    btn = root.querySelector("button"); lbl = root.querySelector("span");
    // keep the player from treating a press on the button as a click on the video
    for (const ev of ["pointerdown", "pointerup", "mousedown", "mouseup", "dblclick"]) btn.addEventListener(ev, e => e.stopPropagation());
    btn.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      const v = cur; if (!v) return;
      if (document.pictureInPictureElement === v) document.exitPictureInPicture().catch(() => {});
      else { v.disablePictureInPicture = false; v.removeAttribute("disablepictureinpicture"); v.requestPictureInPicture().catch(() => {}); }
      hide();
    });
  };
  const place = () => {
    const fs = document.fullscreenElement;
    const parent = fs && fs.tagName !== "VIDEO" ? fs : document.documentElement;
    if (!parent) return false;
    if (host.parentNode !== parent) parent.appendChild(host);
    return true;
  };
  const hide = () => { clearTimeout(hideT); if (btn) btn.classList.remove("on"); cur = null; };
  const show = v => {
    if (!host) make();
    if (!place()) return;
    cur = v;
    const r = v.getBoundingClientRect();
    lbl.textContent = document.pictureInPictureElement === v ? "Pop back in" : "Pop out";
    btn.setAttribute("aria-label", lbl.textContent + " video");
    // in the middle of the part of the video you can see
    const de = document.documentElement;
    btn.style.left = (Math.max(r.left, 0) + Math.min(r.right, de.clientWidth)) / 2 + "px";
    btn.style.top = (Math.max(r.top, 0) + Math.min(r.bottom, window.innerHeight)) / 2 + "px";
    btn.classList.add("on");
    // fades out when the mouse rests, like a player's own controls
    clearTimeout(hideT); hideT = setTimeout(hide, 2500);
  };
  const check = () => {
    frame = 0;
    const fs = document.fullscreenElement;
    if (fs && fs.tagName === "VIDEO") { hide(); return; }
    const v = under(px, py);
    if (v) show(v); else if (cur) hide();
  };
  window.addEventListener("pointermove", e => { px = e.clientX; py = e.clientY; if (!frame) frame = requestAnimationFrame(check); }, { capture: true, passive: true });
  window.addEventListener("scroll", () => { if (cur) hide(); }, { capture: true, passive: true });
  document.addEventListener("fullscreenchange", hide);
  document.addEventListener("mouseleave", hide);
}
const popOutPage = () => "(" + bwPopOut.toString() + ")();";
// every open tab re-installs its page scripts when you change a site's colours or a helper (it takes effect on the next load)
const scriptHooks = new Set();
const runHooks = () => Promise.all([...scriptHooks].map(f => { try { return f(); } catch { return null; } }));

// what crashed and why, kept in %APPDATA%\Blackwall\crash.log (newest last, trimmed to the last 200 lines)
function crashLog(what, d) {
  try {
    const f = path.join(DATA, "crash.log");
    const line = new Date().toISOString() + "  " + what + "  " + JSON.stringify(d) + "\n";
    let old = ""; try { old = fs.readFileSync(f, "utf8"); } catch {}
    fs.writeFileSync(f, (old + line).split("\n").slice(-201).join("\n"));
  } catch {}
}
app.on("child-process-gone", (_e, d) => { if (d.reason !== "clean-exit") crashLog("process " + d.type, { reason: d.reason, exitCode: d.exitCode, name: d.name || "" }); });
process.on("uncaughtException", err => crashLog("main error", { msg: String(err && err.stack || err).slice(0, 600) }));
app.on("web-contents-created", (_e, c) => {
  c.on("render-process-gone", (_ev, d) => crashLog(c.getType() === "webview" ? "tab" : "window", { reason: d.reason, exitCode: d.exitCode, url: (() => { try { return new URL(c.getURL()).hostname; } catch { return ""; } })() }));
  c.on("unresponsive", () => crashLog(c.getType() === "webview" ? "tab froze" : "window froze", { url: (() => { try { return new URL(c.getURL()).hostname; } catch { return ""; } })() }));
  if (c.getType() !== "webview") return;
  // Every page sees one consistent, real Google Chrome: the name tag and the brand details agree ("Google Chrome", not
  // the bare "Chromium" an app browser reports). Google lets real Chrome sign in; a half-disguised browser it blocks.
  // Twitch's sign-in check compares the claimed version with what the engine can actually do, and turns away a
  // browser that claims to be newer than it is ("This browser is not currently supported"). So on Twitch, Blackwall
  // reports its real Chrome version and leaves the page untouched.
  // Xbox Remote Play / Cloud Gaming too: it picks how to stream from the Chrome version a browser claims, and a claimed
  // version newer than the engine left it with sound but no picture.
  const honestSite = url => /^https?:\/\/([^/]*\.)?(twitch\.tv|xbox\.com)(\/|$)/i.test(url || "");
  const modeOf = url => GOOGLE_SIGNIN.test(url || "") ? "ff" : honestSite(url);
  const uaFor = honest => {
    if (honest === "ff") return { userAgent: FIREFOX_UA, platform: "Win32", acceptLanguage: "en-US,en" };
    const major = honest ? process.versions.chrome.split(".")[0] : CHROME_MAJOR;
    const full = honest ? process.versions.chrome : CHROME_MAJOR + ".0.0.0";
    const grease = honest ? "99" : "24";
    return {
      userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`,
      platform: "Win32", acceptLanguage: "en-US,en",
      userAgentMetadata: {
        brands: [{ brand: "Google Chrome", version: major }, { brand: "Chromium", version: major }, { brand: "Not?A_Brand", version: grease }],
        fullVersionList: [{ brand: "Google Chrome", version: full }, { brand: "Chromium", version: full }, { brand: "Not?A_Brand", version: grease + ".0.0.0" }],
        platform: "Windows", platformVersion: "15.0.0", architecture: "x86", model: "", mobile: false, bitness: "64", wow64: false
      }
    };
  };
  // Twitch with the shield off: Blackwall keeps its hands off the page completely (no debugger, colours, helpers or
  // borrowed name). Twitch's bot check can refuse follows when a page is hooked into (Dec 28 2026).
  const ENGINE_UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split(".")[0]}.0.0.0 Safari/537.36`;
  // Dec 28 2026, to find out why Twitch undoes follows: writes only Twitch's reply to a follow (never your sign-in or
  // tokens) to twitch-follow.log. Runs only on Twitch with the shield on.
  let twNet = false; const twReq = new Map();
  const twLog = m => { try { fs.appendFileSync(path.join(DATA, "twitch-follow.log"), new Date().toISOString() + " " + m + "\n"); } catch {} };
  const twWatch = url => {
    const want = /^https?:\/\/([^/]*\.)?twitch\.tv(\/|$)/i.test(url || "") && c.debugger.isAttached();
    if (want === twNet) return;
    twNet = want; twReq.clear();
    if (c.debugger.isAttached()) c.debugger.sendCommand(want ? "Network.enable" : "Network.disable", want ? { maxTotalBufferSize: 4e6, maxResourceBufferSize: 5e5, maxPostDataSize: 20000 } : {}).catch(() => {});
  };
  c.debugger.on("message", (_e, method, p) => {
    if (!twNet || !p) return;
    if (method === "Network.requestWillBeSent") {
      const q = p.request || {}, u = String(q.url || "");
      if (q.method !== "POST" || !/^https:\/\/gql\.twitch\.tv\//i.test(u)) return;
      if (/\/integrity/i.test(u)) return void twReq.set(p.requestId, { what: "bot check" });
      const ops = [...String(q.postData || "").matchAll(/"operationName":"(\w*Follow\w*User\w*)"/g)].map(x => x[1]);
      if (ops.length) twReq.set(p.requestId, { what: ops.join(","), body: true, integrity: Object.keys(q.headers || {}).some(k => /^client-integrity$/i.test(k)) });
      return;
    }
    const x = twReq.get(p.requestId); if (!x) return;
    if (method === "Network.responseReceived") x.status = p.response && p.response.status;
    else if (method === "Network.loadingFailed") { twReq.delete(p.requestId); twLog(x.what + ": failed, " + (p.errorText || "") + " " + (p.blockedReason || "")); }
    else if (method === "Network.loadingFinished") {
      twReq.delete(p.requestId);
      if (!x.body) return twLog(x.what + ": status " + x.status);
      c.debugger.sendCommand("Network.getResponseBody", { requestId: p.requestId }).then(r => {
        let said = "couldn't read it"; try { said = [].concat(JSON.parse(r.base64Encoded ? Buffer.from(r.body, "base64").toString("utf8") : r.body)).map(o => o.errors ? "errors: " + o.errors.map(e => e.message).join("; ") : (Object.values(o.data || {}).map(d => d && d.error ? "refused: " + (d.error.code || "?") : null).filter(Boolean).join("; ") || "ok")).join(" | "); } catch {}
        twLog(x.what + ": status " + x.status + ", bot check pass sent: " + (x.integrity ? "yes" : "no") + ", Twitch said: " + said.slice(0, 300));
      }).catch(() => twLog(x.what + ": status " + x.status + ", reply not available"));
    }
  });
  const plainSite = url => /^https?:\/\/([^/]*\.)?twitch\.tv(\/|$)/i.test(url || "") && !shieldOn("twitch.tv");
  let plain = false;
  const plainSet = url => {
    const want = plainSite(url);
    if (want === plain) return;
    plain = want;
    try {
      if (want) { twNet = false; if (c.debugger.isAttached()) c.debugger.detach(); c.setUserAgent(ENGINE_UA); }
      else { c.setUserAgent(CHROME_UA); attach(url); }
    } catch {}
  };
  let honestNow = null, wdScript = null;
  const uaSet = url => {
    const h = modeOf(url);
    if (h === honestNow || !c.debugger.isAttached()) return;
    honestNow = h;
    c.debugger.sendCommand("Emulation.setUserAgentOverride", uaFor(h)).catch(() => {});
    if (h && wdScript) { c.debugger.sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: wdScript }).catch(() => {}); wdScript = null; }
    else if (!h && !wdScript) c.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: `try { Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false, configurable: true }); } catch (e) {}` }).then(r => { wdScript = r && r.identifier; }).catch(() => {});
  };
  // blood-red Twitch/Crunchyroll, part 1: their CSS files come from other servers, which the page itself isn't allowed to
  // read, so the debugger rewrites each one as it loads. (Style tags and inline styles are handled by TINT_PAGE.)
  let tintPal = ""; const tinted = new Set();
  const tintSet = url => {
    const pal = bwTintPal(url || "", settings.redSites);
    if (pal === tintPal || !c.debugger.isAttached()) return;
    const was = tintPal; tintPal = pal; tinted.clear();
    if (pal && !was) c.debugger.sendCommand("DOM.enable").then(() => c.debugger.sendCommand("CSS.enable")).catch(() => {});
    else if (!pal && was) c.debugger.sendCommand("CSS.disable").then(() => c.debugger.sendCommand("DOM.disable")).catch(() => {});
  };
  c.debugger.on("message", (_e, method, p) => {
    if (method !== "CSS.styleSheetAdded" || !tintPal) return;
    const pal = tintPal;
    const h = p && p.header;
    // only real CSS files: style tags can have rules added by scripts, which replacing the text would wipe
    if (!h || h.isInline || h.isConstructed || h.origin !== "regular" || !/^https?:/i.test(h.sourceURL || "") || tinted.has(h.styleSheetId)) return;
    tinted.add(h.styleSheetId);
    c.debugger.sendCommand("CSS.getStyleSheetText", { styleSheetId: h.styleSheetId })
      .then(r => { const t = r && r.text; if (!t) return; const n = bwTintSheet(t, pal); if (n !== t) return c.debugger.sendCommand("CSS.setStyleSheetText", { styleSheetId: h.styleSheetId, text: n }); })
      .catch(() => {});
  });
  // page scripts (blood-red colours, watching helpers), swapped for fresh ones when your choices change
  let tintId = null, helpId = null, popId = null, ytId = null, twId = null;
  // now: also run them on the page that's already open. After a restart the first page starts loading before these are in
  // place, so it stayed in its own colours until it was reloaded (Dec 28 2026).
  const installScripts = now => {
    if (!c.debugger.isAttached()) return Promise.resolve();
    const add = (source, worldName) => c.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", Object.assign({ source, worldName }, now ? { runImmediately: true } : {})).then(r => r && r.identifier).catch(() => null);
    const rm = id => id ? c.debugger.sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: id }).catch(() => {}) : Promise.resolve();
    const old = [tintId, helpId, popId, ytId, twId]; tintId = helpId = popId = ytId = twId = null;
    return Promise.all(old.map(rm)).then(() => Promise.all([add(tintPage(settings.redSites), "blackwall-tint"), add(helperPage(helperOpts()), "blackwall-helpers"),
      settings.popOut !== false ? add(popOutPage(), "blackwall-popout") : null,
      shieldOn("youtube.com") ? add(YT_ADS) : null,   // no world name: it has to run in the page's own world to see YouTube's answers
      shieldOn("twitch.tv") ? add("if (window !== window.top) " + TW_ADS, "blackwall-twitch-player") : null]))
      .then(([t, h, p, y, w]) => { tintId = t; helpId = h; popId = p; ytId = y; twId = w; });
  };
  // The main Twitch tab gets a resilient player helper even when the debugger
  // wasn't ready on first load. A stable isolated world keeps re-installs idempotent.
  function syncTwitchShield() {
    if (c.isDestroyed() || plain) return;
    const site = siteOf(c.getURL());
    if (!/(^|\.)twitch\.tv$/i.test(site)) return;
    const enabled = shieldOn("twitch.tv") && shieldOn(site);
    const code = enabled ? TW_ADS : "window.__bwTwPage?.stop()";
    return c.executeJavaScriptInIsolatedWorld(1428, [{ code }]).catch(() => {});
  }
  // what the Twitch player helper did (ad shown, stuck, pressed play), to find out why a stream stops
  c.on("console-message", e => { const m = String((e && e.message) || ""); if (m.startsWith("[blackwall-twitch] ") && /^https?:\/\/([^/]*\.)?twitch\.tv(\/|$)/i.test(c.getURL())) twLog("player: " + m.slice(19, 90).replace(/\s+/g, " ")); });
  c.on("dom-ready", syncTwitchShield);
  c.on("did-navigate-in-page", (_event, _url, mainFrame) => {
    if (mainFrame) syncTwitchShield();
  });
  const hook = () => Promise.all([installScripts().then(() => tintSet(c.getURL())), syncTwitchShield()]);
  scriptHooks.add(hook); c.once("destroyed", () => scriptHooks.delete(hook));
  // frames from other sites (Crunchyroll's video player) run in their own process, which the scripts above never reach.
  // Each one is caught as it starts, paused, given the page scripts, then let go, so it's red from its very first frame
  // (it used to get them only after it had loaded, so the player's loading circle showed orange first).
  let frameAuto = false;
  const AUTO = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
  const sids = new Set(), tabId = c.id; frameSids.set(tabId, sids); c.once("destroyed", () => frameSids.delete(tabId));
  c.debugger.on("detach", () => sids.clear());
  c.debugger.on("message", (_e, method, p) => {
    if (method === "Target.detachedFromTarget" && p) sids.delete(p.sessionId);
    if (method !== "Target.attachedToTarget" || !p || !p.sessionId) return;
    if (p.targetInfo && p.targetInfo.type === "iframe") sids.add(p.sessionId);
    const sid = p.sessionId, send = (m, o) => c.debugger.sendCommand(m, o || {}, sid).catch(() => {});
    // whatever happens, the frame (or worker) is let go: a paused one would never load
    const go = () => send("Runtime.runIfWaitingForDebugger");
    if (isTwitchPlayerWorker(p.targetInfo) && /^https?:\/\/([^/]*\.)?twitch\.tv(\/|$)/i.test(c.getURL()) && shieldOn("twitch.tv") && shieldOn(siteOf(c.getURL()))) {
      Promise.race([send("Runtime.evaluate", { expression: TW_WORKER }), new Promise(r => setTimeout(r, 1500))]).finally(go);
      return;
    }
    if (!p.targetInfo || p.targetInfo.type !== "iframe") { go(); return; }
    const scripts = [[tintPage(settings.redSites), "blackwall-tint"], [helperPage(helperOpts()), "blackwall-helpers"]];
    if (settings.popOut !== false) scripts.push([popOutPage(), "blackwall-popout"]);
    Promise.race([
      send("Page.enable").then(() => Promise.all(scripts.map(([source, worldName]) => send("Page.addScriptToEvaluateOnNewDocument", { source, worldName })))).then(() => send("Target.setAutoAttach", AUTO)),
      new Promise(r => setTimeout(r, 1500))
    ]).finally(go);
  });
  function attach(url) {
    // a fresh start each time: nothing set on an earlier connection is still there
    honestNow = null; wdScript = null; tintPal = ""; tinted.clear(); twNet = false; tintId = helpId = popId = ytId = twId = null; frameAuto = false;
    try {
      if (!c.debugger.isAttached()) c.debugger.attach("1.3");
      c.debugger.sendCommand("Page.enable").catch(() => {});
      c.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: FIREFOX_PAGE }).catch(() => {});
      installScripts(true);
      uaSet(url);
      tintSet(url);
      c.debugger.sendCommand("Target.setAutoAttach", AUTO).then(() => { frameAuto = true; }).catch(() => {});
    } catch {}
  }
  attach(c.getURL());
  c.on("did-start-navigation", (_ev, url, _inPlace, isMainFrame) => { if (isMainFrame) { if (!_inPlace) plainSet(url); uaSet(url); tintSet(url); twWatch(url); } });
  // backup for the red loading circle: a tab's very first page can start before the page scripts above are in place
  const crSpin = () => {
    const u = c.getURL(), pal = bwTintPal(u, settings.redSites);
    if (!pal || !/^https:\/\/([^/]*\.)?crunchyroll\.com(\/|$)/i.test(u)) return;
    const css = '[class*="loader__icon"], svg[data-t="loading-state-icon"] { color: ' + bwTintValue("#ff640a", pal) + " !important; }";
    c.executeJavaScript(`(() => { if (document.getElementById("bw-cr-spin")) return; const st = document.createElement("style"); st.id = "bw-cr-spin"; st.textContent = ${JSON.stringify(css)}; (document.head || document.documentElement).appendChild(st); })()`).catch(() => {});
  };
  c.on("did-navigate", crSpin); c.on("dom-ready", crSpin);
  // hide the empty boxes that blocked ads leave behind (filter-list rules for this site)
  c.on("did-navigate", (_ev, url) => { let css = ""; try { css = shieldCss(url); } catch {} if (css) c.insertCSS(css, { cssOrigin: "user" }).catch(() => {}); });
  // backup for frames from other sites, if catching them as they start (above) isn't available: run the scripts once they've loaded
  c.on("did-frame-finish-load", (_ev, isMainFrame, procId, routeId) => {
    if (isMainFrame || frameAuto || plain) return;
    let f = null; try { f = require("electron").webFrameMain.fromId(procId, routeId); } catch {}
    if (!f || f.detached || f.processId === c.mainFrame.processId) return;   // same-process frames already have them
    const u = f.url || "";
    if (bwTintPal(u, settings.redSites)) f.executeJavaScript(tintPage(settings.redSites)).catch(() => {});
    if (/^https:\/\/([^/]*\.)?(crunchyroll\.com|primevideo\.com|twitch\.tv|amazon\.[a-z.]+)(\/|$)/i.test(u)) f.executeJavaScript(helperPage(helperOpts())).catch(() => {});
    // embedded players from other sites (a YouTube video inside a news page) get the Pop out button too
    if (settings.popOut !== false && /^https?:/i.test(u)) f.executeJavaScript(popOutPage()).catch(() => {});
  });
  // YouTube has its own dark theme; Chromium's forced-dark filter can make its volume slider disappear.
  const darkFor = url => DARK_AT_START && !(/^https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\//i.test(url || "") || /^https?:\/\/youtu\.be\//i.test(url || ""));
  const darkSet = url => { if (c.debugger.isAttached()) c.debugger.sendCommand("Emulation.setAutoDarkModeOverride", { enabled: darkFor(url) }).catch(() => {}); };
  darkSet(c.getURL());
  c.on("did-start-navigation", (_ev, url, _inPlace, isMainFrame) => { if (isMainFrame) darkSet(url); });
  c.on("did-navigate", (_ev, url) => darkSet(url));
  // links that want a new tab or window open as a tab here; small sign-in pop-ups keep their own window
  c.setWindowOpenHandler(({ url, disposition, features }) => {
    if (!/^https?:\/\//i.test(url) && url !== "about:blank") return { action: "deny" };
    const signIn = /(accounts\.google|login|signin|sign-in|oauth|auth|sso|appleid|discord\.com\/(api\/)?oauth|paypal|checkout|steamcommunity\.com\/openid)/i.test(url);
    if (disposition === "new-window" && (signIn || features)) {
      if (!signIn && settings.popBlock !== false && !(settings.popAllow || []).includes(siteOf(c.getURL()))) { sendWc(hostOf(c), "web:popup", { url, from: c.id }); return { action: "deny" }; }
      return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, backgroundColor: "#0b0b0f", icon: path.join(__dirname, "assets", "blackwall.png"), webPreferences: { partition: "persist:web" } } };
    }
    sendWc(hostOf(c), "web:open", { url, bg: disposition === "background-tab" });
    return { action: "deny" };
  });
  // a sign-in pop-up can't open more windows of its own: its links open as tabs
  c.on("did-create-window", child => {
    try { child.removeMenu(); child.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url)) sendWc(hostOf(c), "web:open", { url, bg: false }); return { action: "deny" }; }); } catch {}
  });
  // shortcuts work while a page has focus
  c.on("before-input-event", (ev, i) => {
    if (i.type !== "keyDown") return;
    const k = String(i.key || "").toLowerCase(), ctl = i.control || i.meta;
    let combo = null;
    if (ctl && !i.alt) combo = i.shift ? ({ t: "ctrl+shift+t", tab: "ctrl+shift+tab", i: null }[k] || null) : (["t", "w", "l", "r", "tab", "d", "h", "j", "f", "1", "2", "3", "4", "5", "6", "7", "8", "9", "=", "+", "-", "0"].includes(k) ? "ctrl+" + k : null);
    else if (k === "f5") combo = "f5"; else if (k === "f11") combo = "f11"; else if (k === "f12") combo = "f12";
    else if (i.alt && !ctl && (k === "arrowleft" || k === "arrowright" || k === "home")) combo = "alt+" + k;
    if (!combo) return;
    ev.preventDefault(); sendWc(hostOf(c), "web:key", combo);
  });
  c.on("context-menu", (_ev, p) => {
    const items = [], open = d => sendWc(hostOf(c), "web:open", d);
    if (p.linkURL) items.push({ label: "Open link in new tab", click: () => open({ url: p.linkURL, bg: true }) }, { label: "Copy link", click: () => clipboard.writeText(p.linkURL) }, { type: "separator" });
    if (p.mediaType === "image" && p.srcURL) items.push({ label: "Open image in new tab", click: () => open({ url: p.srcURL, bg: true }) }, { label: "Save image", click: () => c.downloadURL(p.srcURL) }, { label: "Copy image", click: () => c.copyImageAt(p.x, p.y) }, { type: "separator" });
    if (p.mediaType === "video") items.push({ label: "Picture in picture", click: () => c.executeJavaScript(`(() => { const v = document.elementFromPoint(${p.x}, ${p.y}); const vid = v && (v.closest("video") || v.querySelector && v.querySelector("video")) || document.querySelector("video"); if (vid) { vid.disablePictureInPicture = false; vid.requestPictureInPicture().catch(() => {}); } })()`, true) }, { type: "separator" });
    if (p.isEditable) items.push({ role: "undo" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }, { type: "separator" });
    else if (p.selectionText) items.push({ role: "copy" }, { label: `Search for "${p.selectionText.slice(0, 24)}${p.selectionText.length > 24 ? "…" : ""}"`, click: () => open({ url: "https://www.google.com/search?q=" + encodeURIComponent(p.selectionText), bg: false }) }, { type: "separator" });
    items.push({ label: "Back", enabled: c.navigationHistory.canGoBack(), click: () => c.navigationHistory.goBack() }, { label: "Forward", enabled: c.navigationHistory.canGoForward(), click: () => c.navigationHistory.goForward() }, { label: "Reload", click: () => c.reload() }, { type: "separator" }, { label: "Inspect", click: () => c.inspectElement(p.x, p.y) });
    Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(hostOf(c)) || win });
  });
});

/* ---------- locked pins (Dec 29 2026): the tab stays on its site and the pages that site links to ----------
   On its own site every link works as usual. On a page the site linked to (its YouTube channel, say), links to anywhere
   else open in a new tab. Sign-in pages are left alone so signing in can finish. */
const locks = new WeakMap();   // tab's page -> address it's locked to
const lockHost = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const lockHome = (u, home) => { const h = lockHost(u), s = lockHost(home); return !!s && (h === s || h.endsWith("." + s)); };
const lockSignIn = u => /[/.](accounts|login|signin|sign-in|oauth2?|auth|sso|appleid)([/.?]|$)/i.test(u);
// sites like YouTube change page without a real page load, so their links are caught as you click them
const LOCK_CLICKS = `(() => { if (window.__bwLock) return; window.__bwLock = 1; window.addEventListener("click", e => {
  if (e.button || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return;
  const a = e.composedPath().find(n => n.tagName === "A" && n.href); if (!a || !/^https?:/i.test(a.href)) return;
  if (a.href.split("#")[0] === location.href.split("#")[0]) return;
  e.preventDefault(); e.stopImmediatePropagation(); window.open(a.href, "_blank");
}, true); })()`;
function lockArm(c) {
  const home = locks.get(c), u = c.getURL();
  if (home && /^https?:/i.test(u) && !lockHome(u, home) && !lockSignIn(u)) c.executeJavaScript(LOCK_CLICKS).catch(() => {});
}
app.on("web-contents-created", (_e, c) => {
  if (c.getType() !== "webview") return;
  c.on("dom-ready", () => lockArm(c));
  c.on("will-navigate", (ev, url) => {
    const home = locks.get(c), at = c.getURL();
    if (!home || lockHome(at, home) || lockHome(url, home) || lockSignIn(at) || lockSignIn(url)) return;
    ev.preventDefault(); sendWc(hostOf(c), "web:open", { url, bg: false });
  });
});
ipcMain.on("tab:lock", (e, id, home) => {
  const c = webContents.fromId(+id);
  if (!c || c.isDestroyed() || c.getType() !== "webview" || !c.hostWebContents || c.hostWebContents.id !== e.sender.id) return;
  if (!home) { locks.delete(c); return; }
  const fresh = !locks.has(c); locks.set(c, String(home));
  if (fresh) { try { c.navigationHistory.clear(); } catch {} }   // Back can't leave for what was open before it was locked
  lockArm(c);
});

// open: { url, bounds } for a tab dragged out of a window; without it, the main window
function createWindow(open) {
  const b = open ? open.bounds : (settings.bounds || {});
  const w = new BrowserWindow({
    width: b.width || 1280, height: b.height || 820, x: b.x, y: b.y, minWidth: 520, minHeight: 360,
    frame: false, backgroundColor: "#07070a", show: false, title: "Blackwall", icon: path.join(__dirname, "assets", "blackwall.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: true }
  });
  wins.add(w);
  w.removeMenu();
  // Taskbar icon: Windows takes it from whatever started the app. Started from its shortcut that's the Blackwall logo, but
  // after a restart from inside the app it's the bare program file, which carries the engine's default icon. Say outright
  // which icon and name this window's taskbar button uses.
  if (process.platform === "win32") {
    try {
      const ico = [path.join(path.dirname(process.execPath), "blackwall-f.ico"), path.join(path.dirname(process.execPath), "blackwall-e.ico"), path.join(path.dirname(process.execPath), "blackwall-d.ico"), path.join(path.dirname(process.execPath), "blackwall-c.ico"), path.join(path.dirname(process.execPath), "blackwall-b.ico"), path.join(path.dirname(process.execPath), "blackwall.ico"), path.join(__dirname, "assets", "blackwall.ico")].find(f => fs.existsSync(f));
      if (ico) { w.setAppDetails({ appId: "Blackwall", appIconPath: ico, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: "Blackwall" }); try { w.setIcon(nativeImage.createFromPath(ico)); } catch {} }
    } catch {}
  }
  // Blackwall's own window only ever shows Blackwall: a link or file dropped on it can't load in its place, it can't
  // open windows, and the pages inside its tabs can't be given extra powers
  w.webContents.on("will-navigate", ev => ev.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-attach-webview", (_ev, prefs, params) => {
    delete prefs.preload; delete prefs.preloadURL;
    prefs.nodeIntegration = false; prefs.nodeIntegrationInSubFrames = false; prefs.contextIsolation = true; prefs.sandbox = true; prefs.webSecurity = true; prefs.allowRunningInsecureContent = false;
    params.partition = "persist:web";
  });
  if (!open && settings.maximized) w.maximize();
  w.once("ready-to-show", () => { w.show(); thumbSet(w, { has: false }); });
  w.loadFile(path.join(__dirname, "index.html"), open ? { query: { open: open.url } } : undefined);
  if (!open) {
    win = w;
    const keep = () => { if (!w.isMaximized() && !w.isMinimized() && !w.isFullScreen()) settings.bounds = w.getBounds(); settings.maximized = w.isMaximized(); };
    w.on("resize", keep); w.on("move", keep);
    w.on("close", () => { keep(); saveSettings(); });
  }
  for (const ev of ["maximize", "unmaximize", "enter-full-screen", "leave-full-screen", "focus", "blur"]) w.on(ev, () => sendWc(w.webContents, "win:state", { max: w.isMaximized(), full: w.isFullScreen(), front: w.isFocused() }));
  w.on("closed", () => { wins.delete(w); if (win === w) win = [...wins][0] || null; });
  return w;
}

const winOf = e => BrowserWindow.fromWebContents(e.sender) || win;

/* ---------- taskbar popup (hover Blackwall on the taskbar): volume down, play/pause, volume up and mute for what's playing ---------- */
// icons drawn here (32 px, shown at 16): white shapes, smoothed by sampling each pixel 4×4 times
let thumbIco = null;
function thumbIcons() {
  if (thumbIco) return thumbIco;
  const poly = pts => (x, y) => { let n = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) n = !n; } return n; };
  const rect = (x0, y0, x1, y1) => (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
  const line = (x0, y0, x1, y1, w) => (x, y) => { const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - x0 - t * dx, y - y0 - t * dy) <= w / 2; };
  const arc = (r0, r1) => (x, y) => { const d = Math.hypot(x - 15, y - 16); return x > 19 && d >= r0 && d <= r1 && Math.abs(y - 16) < (x - 15) * 1.3; };
  const speaker = poly([[3, 12], [8, 12], [15, 6], [15, 26], [8, 20], [3, 20]]);
  const draw = (...shapes) => {
    const S = 32, buf = Buffer.alloc(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let hit = 0; for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) { const px = x + (sx + .5) / 4, py = y + (sy + .5) / 4; if (shapes.some(f => f(px, py))) hit++; }
      const a = Math.round(hit / 16 * 255), o = (y * S + x) * 4;
      buf[o] = buf[o + 1] = buf[o + 2] = a; buf[o + 3] = a;   // BGRA, premultiplied white
    }
    return nativeImage.createFromBitmap(buf, { width: S, height: S, scaleFactor: 2 });
  };
  thumbIco = {
    play: draw(poly([[9, 6], [9, 26], [26, 16]])),
    pause: draw(rect(8, 6, 13, 26), rect(19, 6, 24, 26)),
    down: draw(speaker, rect(19, 14.5, 29, 17.5)),
    up: draw(speaker, rect(19, 14.5, 29, 17.5), rect(22.5, 11, 25.5, 21)),
    sound: draw(speaker, arc(6, 8.4), arc(10.5, 12.9)),
    muted: draw(speaker, line(19, 11, 29, 21, 2.8), line(29, 11, 19, 21, 2.8))
  };
  return thumbIco;
}
// in the tab (and each frame inside it, like Crunchyroll's player): the video or song that's playing, or was
const THUMB_PICK = `const vs = [...document.querySelectorAll("video, audio")]; const v = vs.find(x => !x.paused && !x.ended) || vs.find(x => x.dataset.sbPaused) || vs.find(x => x.currentTime > 1 && !x.ended) || vs.find(x => x.readyState > 0);`;
const THUMB_STATE_JS = `(() => { ${THUMB_PICK} if (!v) return null; const p = document.getElementById("movie_player"); let vol = Math.round(v.muted ? 0 : v.volume * 100); try { if (p && p.getVolume) vol = p.isMuted && p.isMuted() ? 0 : Math.round(p.getVolume()); } catch (e) {} return { paused: v.paused, vol }; })()`;
// YouTube keeps its own volume (it would undo a change made to the video itself), so it's asked through its player
const thumbVol = d => `const p = document.getElementById("movie_player"); if (p && p.getVolume && p.setVolume) { const n = Math.max(0, Math.min(100, Math.round(p.getVolume() + (${d})))); p.setVolume(n); if (n > 0 && p.isMuted && p.isMuted()) p.unMute(); } else { v.volume = Math.max(0, Math.min(1, Math.round((v.volume + (${d}) / 100) * 100) / 100)); if (v.volume > 0) v.muted = false; }`;
const THUMB_ACT = { toggle: `delete v.dataset.sbPaused; if (v.paused) v.play().catch(() => {}); else v.pause();`, up: thumbVol(10), down: thumbVol(-10) };
const thumbLast = new WeakMap(), thumbTab = new WeakMap(), thumbBusy = new WeakSet();
// the frame of the tab with the media in it: one that's playing wins
async function thumbFind(c) {
  let best = null;
  for (const f of c.mainFrame.framesInSubtree) {
    const st = await crAsk(f, THUMB_STATE_JS);
    if (st && (!best || (best.st.paused && !st.paused))) best = { f, st };
    if (best && !best.st.paused) break;
  }
  return best;
}
function thumbSet(w, st) {
  if (process.platform !== "win32" || !w || w.isDestroyed()) return;
  const key = JSON.stringify(st); if (thumbLast.get(w) === key) return; thumbLast.set(w, key);
  const I = thumbIcons(), on = !!st.has, flags = on ? [] : ["disabled"], vol = on && st.vol != null ? " (" + st.vol + "%)" : "";
  const act = a => () => thumbAct(w, a);
  try {
    w.setThumbarButtons([
      { tooltip: "Volume down" + vol, icon: I.down, click: act("down"), flags },
      { tooltip: on && !st.paused ? "Pause" : "Play", icon: on && !st.paused ? I.pause : I.play, click: act("toggle"), flags },
      { tooltip: "Volume up" + vol, icon: I.up, click: act("up"), flags },
      { tooltip: st.muted ? "Unmute tab" : "Mute tab", icon: st.muted ? I.muted : I.sound, click: act("mute"), flags }
    ]);
  } catch {}
}
async function thumbRefresh(w, d) {
  if (!w || w.isDestroyed() || thumbBusy.has(w)) return;
  thumbBusy.add(w);
  try {
    const c = d && d.id ? webContents.fromId(d.id) : null;
    thumbTab.set(w, c && !c.isDestroyed() ? c.id : 0);
    const hit = c && !c.isDestroyed() ? await thumbFind(c) : null;
    thumbSet(w, hit ? { has: true, paused: hit.st.paused, vol: hit.st.vol, muted: !!d.muted } : { has: false });
  } catch {} finally { thumbBusy.delete(w); }
}
async function thumbAct(w, a) {
  if (!w || w.isDestroyed()) return;
  // the tab's mute switch belongs to the window (it shows on the tab), so the window does it
  if (a === "mute") { sendWc(w.webContents, "thumb:act", "mute"); return; }
  const c = webContents.fromId(thumbTab.get(w) || 0); if (!c || c.isDestroyed()) return;
  const hit = await thumbFind(c); if (!hit) return;
  await hit.f.executeJavaScript(`(() => { ${THUMB_PICK} if (!v) return; ${THUMB_ACT[a]} })()`, true).catch(() => {});   // true: counts as a click, so play is allowed
  setTimeout(() => sendWc(w.webContents, "thumb:act", "refresh"), 150);
}
ipcMain.on("thumb:tab", (e, d) => thumbRefresh(winOf(e), d));
ipcMain.on("win:min", e => winOf(e).minimize());
ipcMain.on("win:max", e => { const w = winOf(e); w.isMaximized() ? w.unmaximize() : w.maximize(); });
ipcMain.on("win:close", e => winOf(e).close());
ipcMain.on("win:full", (e, on) => { const w = winOf(e); w.setFullScreen(on === undefined ? !w.isFullScreen() : !!on); });
// a tab dropped on another window's tab row: every window hears it, and the one it came from closes its copy
ipcMain.on("tab:claim", (e, tok) => {
  if (typeof tok !== "string" || !/^[a-z0-9]{1,20}$/.test(tok)) return;
  sendAll("tab:claimed", tok);
  const w = winOf(e); if (w && !w.isDestroyed()) w.focus();
});
// a tab dragged out of a window: a new window where it was dropped, the same size as the one it came from
ipcMain.on("win:new", (e, o) => {
  const url = String((o && o.url) || "");
  if (!/^https?:\/\//i.test(url)) return;
  const src = winOf(e), sb = src.getNormalBounds();
  const px = Math.round(Number(o.x) || sb.x), py = Math.round(Number(o.y) || sb.y);
  const wa = require("electron").screen.getDisplayNearestPoint({ x: px, y: py }).workArea;
  const width = Math.min(sb.width, wa.width), height = Math.min(sb.height, wa.height);
  const x = Math.min(Math.max(px - 120, wa.x), wa.x + wa.width - width), y = Math.min(Math.max(py - 20, wa.y), wa.y + wa.height - height);
  createWindow({ url, bounds: { x, y, width, height } });
});
const cfgOut = () => ({ adBlock: settings.adBlock !== false, popBlock: settings.popBlock !== false, search: settings.search || "google", forceDark: !!settings.forceDark, darkNeedsRestart: !!settings.forceDark !== DARK_AT_START,
  skipIntro: settings.skipIntro !== false, twitchPoints: settings.twitchPoints !== false, popOut: settings.popOut !== false, redSites: settings.redSites || {}, crSothis: settings.crSothis !== false,
  version: app.getVersion(), iceCount: adHosts.size });   // shown in the start-up breach
const darkApply = () => { try { require("electron").nativeTheme.themeSource = settings.forceDark ? "dark" : "system"; } catch {} };
app.whenReady().then(darkApply);
ipcMain.handle("cfg:get", () => cfgOut());
// address bar search suggestions, from the search engine picked in settings
const SUGGEST = {
  google: q => ["https://suggestqueries.google.com/complete/search?client=firefox&q=" + q, j => j[1]],
  ddg: q => ["https://duckduckgo.com/ac/?type=list&q=" + q, j => j[1]],
  bing: q => ["https://api.bing.com/osjson.aspx?query=" + q, j => j[1]],
  brave: q => ["https://search.brave.com/api/suggest?q=" + q, j => j[1]]
};
ipcMain.handle("suggest:get", async (_e, q) => {
  q = String(q || "").trim().slice(0, 200); if (!q) return [];
  const [url, pick] = (SUGGEST[settings.search] || SUGGEST.google)(encodeURIComponent(q));
  try {
    const { net } = require("electron");
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 2500);
    const r = await net.fetch(url, { signal: ac.signal, headers: { "Accept": "application/json" } }); clearTimeout(t);
    if (!r.ok) return [];
    const j = JSON.parse(await r.text());
    const list = pick(j);
    return Array.isArray(list) ? list.filter(x => typeof x === "string").slice(0, 8) : [];
  } catch { return []; }
});
// Translate to English: the page's text goes to Google Translate from here (pages' own rules can't block it), in batches
const trDecode = s => String(s).replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
async function trFetch(url, opts, ms) {
  const { net } = require("electron");
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms || 8000);
  try { const r = await net.fetch(url, { ...opts, signal: ac.signal }); if (!r.ok) throw new Error("http " + r.status); return JSON.parse(await r.text()); } finally { clearTimeout(t); }
}
async function trOne(q) {   // one piece of text, the long-standing way
  const j = await trFetch("https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=" + encodeURIComponent(q), {}, 8000);
  if (!Array.isArray(j) || !Array.isArray(j[0])) throw new Error("shape");
  return j[0].map(s => (Array.isArray(s) && typeof s[0] === "string") ? s[0] : "").join("");
}
ipcMain.handle("tr:run", async (_e, list) => {
  if (!Array.isArray(list) || !list.length) return [];
  const texts = list.slice(0, 120).map(x => String(x || "").slice(0, 4500));
  const fix = (src, out) => /&(#\d+|amp|lt|gt|quot);/.test(out) && !/&/.test(src) ? trDecode(out) : out;
  try {   // all of them in one go
    const body = texts.map(q => "q=" + encodeURIComponent(q)).join("&");
    const j = await trFetch("https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&tl=en", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body }, 10000);
    let out = null;
    if (Array.isArray(j) && j.length === texts.length && texts.length > 1) out = j.map(x => Array.isArray(x) ? x[0] : x);
    else if (texts.length === 1) out = [Array.isArray(j) ? (Array.isArray(j[0]) ? j[0][0] : j[0]) : j];
    if (out && out.every(x => typeof x === "string")) return out.map((x, i) => fix(texts[i], x));
  } catch {}
  const out = new Array(texts.length).fill(null); let i = 0;   // one at a time (4 at once) if that didn't work
  await Promise.all([0, 1, 2, 3].map(async () => { while (i < texts.length) { const k = i++; try { out[k] = fix(texts[k], await trOne(texts[k])); } catch {} } }));
  return out.some(x => x != null) ? out : null;
});
ipcMain.handle("cfg:set", async (_e, o) => {
  let helpers = !!(o && "adBlock" in o && (o.adBlock !== false) !== (settings.adBlock !== false));   // YouTube's advert script comes and goes with the shield
  for (const k of ["adBlock", "popBlock", "search", "forceDark"]) if (o && k in o) settings[k] = o[k];
  for (const k of ["skipIntro", "twitchPoints", "popOut"]) if (o && k in o) { settings[k] = !!o[k]; helpers = true; }
  if (o && "crSothis" in o) settings.crSothis = !!o.crSothis;
  saveSettings(); darkApply();
  if (helpers) await runHooks();
  return cfgOut();
});
ipcMain.handle("perm:answer", (_e, { id, allow, remember }) => { const w = permWait.get(id); if (!w) return; permWait.delete(id); if (remember) for (const k of w.kinds) permSet(w.site, k, allow ? "allow" : "block"); try { w.cb(!!allow); } catch {} });
ipcMain.handle("site:get", (_e, u) => { const site = siteOf(u); if (!site) return null; const p = {}; for (const k of ["camera", "mic", "location", "notifications"]) p[k] = permGet(site, k); return { site, perms: p, shield: !(settings.adAllow || []).includes(site), popups: !(settings.popAllow || []).includes(site), red: !!bwTintPal("https://" + site + "/", settings.redSites) }; });
ipcMain.handle("site:set", async (_e, { url, key, val }) => {
  const site = siteOf(url); if (!site) return null;
  if (["camera", "mic", "location", "notifications"].includes(key) && ["ask", "allow", "block"].includes(val)) permSet(site, key, val);
  for (const [k, list] of [["shield", "adAllow"], ["popups", "popAllow"]]) if (key === k) { const s = new Set(settings[list] || []); if (val) s.delete(site); else s.add(site); settings[list] = [...s]; saveSettings(); }
  if (key === "shield" && (site === "youtube.com" || /(^|\.)twitch\.tv$/i.test(site))) await runHooks();
  // blood red on or off for this site; matching the built-in choice just drops your override
  if (key === "red") {
    const map = Object.assign({}, settings.redSites); delete map[site];
    if (!!val !== !!bwTintPal("https://" + site + "/", map)) map[site] = !!val;
    settings.redSites = map; saveSettings(); await runHooks();
  }
  return true;
});
ipcMain.handle("site:clear", async (_e, u) => { const site = siteOf(u); if (!site) return false; const ses = session.fromPartition("persist:web"); const origins = ["https://" + site, "https://www." + site, "http://" + site, "http://www." + site]; for (const origin of origins) { try { await ses.clearStorageData({ origin }); } catch {} } try { const cs = await ses.cookies.get({ domain: site }); for (const c of cs) { const url = (c.secure ? "https://" : "http://") + c.domain.replace(/^\./, "") + c.path; await ses.cookies.remove(url, c.name).catch(() => {}); } } catch {} return true; });
ipcMain.handle("ad:count", (_e, id) => adCounts.get(id) || 0);
ipcMain.handle("ad:info", () => filters.info());
ipcMain.handle("dl:open", (_e, f) => downloadAction("open", f));
ipcMain.handle("dl:show", (_e, f) => downloadAction("show", f));
ipcMain.handle("dl:folder", () => downloadAction("folder"));
// Import bookmarks from Chrome (or Edge, Brave, Opera GX): reads their Bookmarks file on this PC; nothing leaves the PC
ipcMain.handle("import:bookmarks", (_e, which) => {
  const L = process.env.LOCALAPPDATA || "", R = process.env.APPDATA || "";
  const places = { chrome: path.join(L, "Google", "Chrome", "User Data"), edge: path.join(L, "Microsoft", "Edge", "User Data"), brave: path.join(L, "BraveSoftware", "Brave-Browser", "User Data"), operagx: path.join(R, "Opera Software", "Opera GX Stable") };
  const base = places[which] || places.chrome;
  const files = [];
  try { if (fs.existsSync(path.join(base, "Bookmarks"))) files.push(path.join(base, "Bookmarks")); for (const d of fs.readdirSync(base)) if (/^(Default|Profile \d+)$/.test(d) && fs.existsSync(path.join(base, d, "Bookmarks"))) files.push(path.join(base, d, "Bookmarks")); } catch {}
  if (!files.length) return { ok: false, err: "Couldn't find that browser's bookmarks on this PC." };
  const conv = n => n.type === "folder" ? { f: true, t: n.name || "Folder", items: (n.children || []).map(conv).filter(Boolean) } : (n.type === "url" && /^https?:/i.test(n.url || "") ? { u: n.url, t: n.name || n.url } : null);
  const out = [];
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8")), r = j.roots || {};
      const prof = path.basename(path.dirname(f));
      const items = [];
      if (r.bookmark_bar) items.push(...(r.bookmark_bar.children || []).map(conv).filter(Boolean));
      for (const k of ["other", "synced"]) if (r[k] && (r[k].children || []).length) items.push({ f: true, t: k === "other" ? "Other bookmarks" : "Mobile bookmarks", items: r[k].children.map(conv).filter(Boolean) });
      if (items.length) out.push({ prof, items });
    } catch {}
  }
  return { ok: true, profiles: out };
});
const frameSids = new Map();   // tab -> its frames that run in processes of their own
// freeze or wake a background tab: its scripts, timers and animations stop until you come back to it.
// (Hidden tabs aren't throttled by Chromium on their own, because each one is still "visible" inside the window.)
ipcMain.handle("tab:freeze", async (e, id, on) => {
  const c = webContents.fromId(Number(id));
  if (!c || c.isDestroyed() || c.getType() !== "webview" || !c.hostWebContents || c.hostWebContents.id !== e.sender.id) return false;
  if (!c.debugger.isAttached()) return false;
  try { await c.debugger.sendCommand("Page.setWebLifecycleState", { state: on ? "frozen" : "active" }); } catch { return false; }
  // a frozen page never tidies up after itself, so its leftovers are cleared now (and those of the ad and player frames inside it)
  if (on) for (const sid of [undefined, ...(frameSids.get(c.id) || [])]) c.debugger.sendCommand("HeapProfiler.collectGarbage", {}, sid).catch(() => {});
  return true;
});
// Top-row stats: memory used by every Blackwall process, time since it opened, and ping to the site you're on
const START_AT = Date.now();
// a video player inside a frame from another site (like Crunchyroll's): the window's own scripts can't reach it,
// so the window asks here and it runs in the tab's frames. Only for tabs (webviews) inside the window that asks; the first frame with an answer wins.
ipcMain.handle("frame:run", async (e, id, js, gesture) => {
  const c = webContents.fromId(Number(id) || 0);
  if (!c || c.isDestroyed() || c.getType() !== "webview" || !c.hostWebContents || c.hostWebContents.id !== e.sender.id) return null;
  if (typeof js !== "string" || js.length > 20000) return null;
  for (const f of c.mainFrame.framesInSubtree) {
    if (f === c.mainFrame || f.detached) continue;
    let r = null; try { r = await Promise.race([f.executeJavaScript(js, !!gesture), new Promise(res => setTimeout(() => res(null), 1500))]); } catch {}
    if (r != null && r !== false && !(typeof r === "object" && r.has === false) && r !== "none") return r;
  }
  return null;
});
/* ---------- Weather (Dec 14 2026): the city you picked in Dusk (Settings → Top bar), from Open-Meteo (free, no key).
   Checked every 10 minutes; nothing about you is sent, only the city's coordinates. ---------- */
let wxCache = null;
ipcMain.handle("wx:get", async () => {
  try {
    let s = {}; try { s = JSON.parse(fs.readFileSync(path.join(app.getPath("appData"), "Sothis", "window.json"), "utf8")) || {}; } catch {}
    const loc = s.wxLoc, unit = s.wxUnit === "C" ? "C" : "F";
    if (!loc || !isFinite(loc.lat) || !isFinite(loc.lon) || s.wxOn === false) return null;
    const key = loc.lat + "," + loc.lon + unit;
    if (wxCache && wxCache.key === key && Date.now() - wxCache.at < 10 * 60000) return wxCache.data;
    const { net } = require("electron");
    const u = "https://api.open-meteo.com/v1/forecast?latitude=" + loc.lat + "&longitude=" + loc.lon + "&current=temperature_2m,apparent_temperature,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto" + (unit === "F" ? "&temperature_unit=fahrenheit" : "");
    const j = await (await net.fetch(u)).json(), c = j.current || {}, d = j.daily || {};
    const data = { city: loc.name, t: c.temperature_2m, feel: c.apparent_temperature, code: c.weather_code, day: !!c.is_day, hi: (d.temperature_2m_max || [])[0], lo: (d.temperature_2m_min || [])[0], unit };
    wxCache = { key, at: Date.now(), data };
    return data;
  } catch { return wxCache ? wxCache.data : null; }
});
/* ---------- Your Discord call (Dec 21 2026): Dusk is connected to Discord and keeps who's in your call in a small local file;
   Blackwall shows it in the top bar, and over a full-screen video as a small corner overlay. ---------- */
const CALL_FILE = path.join(app.getPath("appData"), "Sothis", "discord-call.json");
let call = null, callOv = null, callOvReady = null, callOvT = 0;
function callRead() {
  let j = null; try { j = JSON.parse(fs.readFileSync(CALL_FILE, "utf8")); } catch {}
  call = j && j.dusk && j.channel && Array.isArray(j.channel.members) && j.channel.members.length ? j.channel : null;
  for (const w of BrowserWindow.getAllWindows()) if (w !== callOv && !w.isDestroyed()) sendWc(w.webContents, "call:state", call);
  callOvUpdate();
}
fs.watchFile(CALL_FILE, { interval: 600 }, callRead);
app.whenReady().then(() => setTimeout(callRead, 1500));
ipcMain.handle("call:get", () => call);
ipcMain.handle("call:ov", (_e, on) => { if (typeof on === "boolean") { settings.callOv = on; saveSettings(); callOvUpdate(); } return settings.callOv !== false; });
// full screen (a video, or F11): a small list of who's in the call in the top-right corner, talkers lit up. Never takes clicks.
function callOvUpdate() {
  const full = BrowserWindow.getAllWindows().find(w => w !== callOv && !w.isDestroyed() && w.isFullScreen() && w.isVisible() && !w.isMinimized());
  if (!full || !call || settings.callOv === false) {
    if (callOv && !callOv.isDestroyed()) { callOv.hide(); clearTimeout(callOvT); callOvT = setTimeout(() => { if (callOv && !callOv.isDestroyed() && !callOv.isVisible()) callOv.destroy(); }, 60e3); }   // not needed for a minute: give its memory back
    return;
  }
  clearTimeout(callOvT);
  if (!callOv || callOv.isDestroyed()) {
    callOv = new BrowserWindow({ width: 260, height: 400, show: false, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true,
      hasShadow: false, backgroundColor: "#00000000", webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
    callOv.setIgnoreMouseEvents(true);
    callOv.on("closed", () => { callOv = null; callOvReady = null; });
    callOvReady = callOv.loadFile(path.join(__dirname, "call-overlay.html")).catch(() => {});
  }
  callOvReady.then(() => {
    if (!callOv || callOv.isDestroyed()) return;
    const b = full.getBounds();
    callOv.setBounds({ x: b.x + b.width - 260 - 18, y: b.y + 18, width: 260, height: 400 });
    callOv.webContents.executeJavaScript("render(" + JSON.stringify(call) + ")").catch(() => {});
    callOv.setAlwaysOnTop(true, "screen-saver"); if (!callOv.isVisible()) callOv.showInactive();
  });
}
app.on("browser-window-created", (_e, w) => { for (const ev of ["enter-full-screen", "leave-full-screen", "enter-html-full-screen", "leave-html-full-screen", "minimize", "restore", "hide", "show", "closed"]) w.on(ev, () => { if (w !== callOv) setTimeout(callOvUpdate, 120); }); });
app.on("will-quit", () => { try { fs.unwatchFile(CALL_FILE); } catch {} });
ipcMain.handle("stats:get", () => {
  // private memory (what Task Manager calls "Memory"); the working set also counts memory the processes share, many times over
  let kb = 0; try { for (const m of app.getAppMetrics()) kb += (m.memory && (m.memory.privateBytes || m.memory.workingSetSize || 0)) || 0; } catch {}
  return { ramMB: Math.round(kb / 1024), upS: Math.floor((Date.now() - START_AT) / 1000) };
});
ipcMain.handle("stats:ping", async (_e, url) => {
  let origin = ""; try { const u = new URL(String(url)); if (!/^https?:$/.test(u.protocol)) return null; origin = u.origin; } catch { return null; }
  const { net } = require("electron");
  const once = async () => { const t0 = performance.now(); const c = new AbortController(); const to = setTimeout(() => c.abort(), 4000); try { await session.fromPartition("persist:web").fetch(origin + "/favicon.ico", { method: "HEAD", cache: "no-store", signal: c.signal }); return performance.now() - t0; } catch { return null; } finally { clearTimeout(to); } };
  await once();   // the first one opens the connection; the second is the real round trip
  const ms = await once();
  return ms == null ? null : Math.round(ms);
});
/* ---------- Crunchyroll → Sothis (built-in version of the "Sothis for Crunchyroll" extension): which episode you're
   watching and where you are in it go to Sothis on this PC (127.0.0.1 only), which puts it in your Discord status ---------- */
const CR_META_JS = `(() => {
  if (!/\\/watch\\//.test(location.pathname)) return null;
  const txt = el => (el && el.textContent || "").replace(/\\s+/g, " ").trim();
  let j = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { const d = JSON.parse(s.textContent), all = Array.isArray(d) ? d : d["@graph"] || [d]; j = all.find(x => x && /Episode/i.test(String(x["@type"]))); if (j) break; } catch (e) {}
  }
  let show = "", season = "", ep = "", title = "", img = "";
  if (j) {
    show = (j.partOfSeries && j.partOfSeries.name) || ""; season = String((j.partOfSeason && j.partOfSeason.seasonNumber) || "");
    ep = String(j.episodeNumber || ""); title = j.name || "";
    img = Array.isArray(j.image) ? j.image[0] : (j.image && j.image.url) || j.image || j.thumbnailUrl || ""; if (Array.isArray(img)) img = img[0];
  }
  const m = /^(?:S(\\d+)\\s*)?E(\\d+(?:\\.\\d+)?)\\s*[-–]\\s*(.*)$/i.exec(txt(document.querySelector("h1")));
  if (m) { if (!ep) ep = m[2]; if (!title) title = m[3]; if (!season && m[1]) season = m[1]; }
  if (!show) show = txt(document.querySelector('a[href*="/series/"] h4, a[href*="/series/"] [class*="title"], a[href*="/series/"]'));
  if (!season) { const sm = /Season\\s*(\\d+)/i.exec(txt(document.querySelector('[class*="season"]')) || ""); if (sm) season = sm[1]; }
  if (!img) { const og = document.querySelector('meta[property="og:image"]'); if (og) img = og.content; }
  if (title && ep) title = String(title).replace(new RegExp("^E" + ep + "\\\\s*[-–]\\\\s*"), "");
  return { watch: true, show: String(show).slice(0, 100), season: String(season).slice(0, 6), ep: String(ep).slice(0, 8), title: String(title).slice(0, 120), img: /^https:\\/\\//.test(img) ? String(img) : "" };
})()`;
const CR_VIDEO_JS = `(() => { const v = [...document.querySelectorAll("video")].find(x => x.duration > 30); return v ? { time: v.currentTime, dur: v.duration, paused: v.paused || v.ended } : null; })()`;
const crIsWatch = u => { try { const x = new URL(u); return x.hostname === "www.crunchyroll.com" && /\/watch\//.test(x.pathname); } catch { return false; } };
// a page that doesn't answer (frozen, or busy loading) is skipped rather than waited on
const crAsk = (frame, js) => Promise.race([frame.executeJavaScript(js, false).catch(() => null), new Promise(r => setTimeout(() => r(null), 1500))]);
let crSent = false;
function crPost(body) {
  try {
    const data = JSON.stringify(body);
    const req = require("http").request({ host: "127.0.0.1", port: 47823, path: "/crunchyroll", method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) }, timeout: 2000 }, res => res.resume());
    req.on("error", () => {}); req.on("timeout", () => req.destroy());
    req.end(data);
  } catch {}
}
async function crTick() {
  if (settings.crSothis === false) { if (crSent) { crSent = false; crPost({ gone: true }); } return; }
  const pages = webContents.getAllWebContents().filter(c => !c.isDestroyed() && c.getType() === "webview" && crIsWatch(c.getURL()));
  let best = null;
  for (const c of pages) {
    const meta = await crAsk(c.mainFrame, CR_META_JS);
    if (!meta || (!meta.show && !meta.ep)) continue;
    // the player runs in its own frame (static.crunchyroll.com)
    let video = null;
    for (const f of c.mainFrame.framesInSubtree) { let h = ""; try { h = new URL(f.url).hostname; } catch {} if (!/(^|\.)crunchyroll\.com$/.test(h)) continue; video = await crAsk(f, CR_VIDEO_JS); if (video) break; }
    const hit = Object.assign({}, meta, { url: c.getURL() }, video || { paused: true });
    // more than one episode open: the one that's playing wins
    if (!best || (best.paused && !hit.paused)) best = hit;
  }
  if (best) { crSent = true; crPost(best); }
  else if (crSent) { crSent = false; crPost({ gone: true }); }
}
app.whenReady().then(() => setInterval(crTick, 4000));
app.on("will-quit", () => { if (crSent) crPost({ gone: true }); });

/* ---------- mouse battery (from Sothis): read in its own process so a sleeping receiver can't freeze Blackwall ---------- */
const BATT_EVERY = 120000, BATT_TIMEOUT = 8000;
const BATT_BRANDS = ["auto", "gwolves", "logitech", "razer", "bluetooth", "off"];
const battBrand = () => BATT_BRANDS.includes(settings.battBrand) ? settings.battBrand : "auto";
let battery = { state: "checking" }, battWorker = null, battPending = null, battAlerted = { 20: false, 10: false };
function battStart() {
  const w = require("electron").utilityProcess.fork(path.join(__dirname, "battery-worker.js"), [], { serviceName: "Blackwall mouse battery" });
  battWorker = w;
  w.on("message", m => { if (battWorker === w) battFinish(m); });
  w.on("exit", () => { if (battWorker !== w) return; battWorker = null; battFinish({ state: "error", message: "Device access failed. Wake the mouse and refresh." }); });
}
function battFinish(r) { if (!battPending) return; clearTimeout(battPending.timer); const p = battPending; battPending = null; p.resolve(r); }
function battRead() {
  if (battPending) return battPending.promise;
  if (battBrand() === "off") return Promise.resolve({ state: "off" });
  if (!battWorker) battStart();
  let resolve; const promise = new Promise(r => { resolve = r; });
  battPending = { promise, resolve, timer: setTimeout(() => { if (battWorker) { battWorker.kill(); battWorker = null; } battFinish({ state: "error", message: "The mouse took too long to answer. Wake it and refresh." }); }, BATT_TIMEOUT) };
  battWorker.postMessage({ cmd: "read", brand: battBrand() });
  return promise;
}
async function battRefresh() {
  if (battery.state !== "ok") { battery = Object.assign({}, battery, { checking: true }); sendAll("batt:state", battery); }
  const r = await battRead();
  // keep the last good reading if the mouse dozes off between checks
  if (r.state === "asleep" && battery.state === "ok") battery = Object.assign({}, battery, { stale: true, checking: false });
  else battery = Object.assign({}, r, { at: Date.now(), checking: false });
  if (r.state === "ok") { battAlert(r); battRecord(r); }
  sendAll("batt:state", battery);
  return battery;
}
// history: one point every 10 minutes (or when the level or charging changes), kept for 7 days
const battHistFile = () => path.join(DATA, "battery-history.json");
let battHist = null;
function battLoadHist() { if (battHist) return battHist; try { battHist = JSON.parse(fs.readFileSync(battHistFile(), "utf8")); } catch { battHist = []; } if (!Array.isArray(battHist)) battHist = []; return battHist; }
function battRecord(r) {
  const h = battLoadHist(), now = Date.now(), last = h[h.length - 1], p = Math.round(r.percent), c = !!r.charging;
  if (last && now - last.t < 10 * 60000 && last.p === p && last.c === c) return;
  h.push({ t: now, p, c });
  while (h.length && h[0].t < now - 7 * 864e5) h.shift();
  try { fs.writeFileSync(battHistFile(), JSON.stringify(h)); } catch {}
}
function battEstimate(h) {
  const cur = h[h.length - 1]; if (!cur) return null; if (cur.c) return { charging: true };
  let i = h.length - 1;
  while (i > 0 && !h[i - 1].c && h[i - 1].p >= h[i].p - 1 && cur.t - h[i - 1].t < 72 * 36e5) i--;
  const first = h[i], hrs = (cur.t - first.t) / 36e5, drop = first.p - cur.p;
  if (hrs < 2 || drop < 3) return { learning: true };
  return { hoursLeft: cur.p / (drop / hrs) };
}
function battAlert(r) {
  if (r.charging || r.percent > 25) { battAlerted = { 20: false, 10: false }; return; }
  const { Notification } = require("electron");
  if (settings.lowAlert === false || !Notification.isSupported()) return;
  for (const lvl of [10, 20]) if (r.percent <= lvl && !battAlerted[lvl]) {
    battAlerted[10] = battAlerted[10] || r.percent <= 10; battAlerted[20] = true;
    new Notification({ title: "Mouse battery at " + r.percent + "%", body: lvl === 10 ? "Plug in your mouse soon." : "Your mouse battery is getting low.", icon: path.join(__dirname, "assets", "blackwall.png") }).show();
    break;
  }
}
ipcMain.handle("batt:get", () => Object.assign({ brand: battBrand(), lowAlert: settings.lowAlert !== false }, battery));
ipcMain.handle("batt:refresh", () => battRefresh());
ipcMain.handle("batt:history", () => { const h = battLoadHist(); return { points: h, estimate: battEstimate(h) }; });
ipcMain.handle("batt:brand", (_e, b) => {
  if (BATT_BRANDS.includes(b) && b !== battBrand()) { settings.battBrand = b; saveSettings(); battery = { state: b === "off" ? "off" : "checking" }; sendAll("batt:state", battery); battRefresh(); }
  return battBrand();
});
ipcMain.handle("batt:alert", (_e, on) => { settings.lowAlert = !!on; saveSettings(); return settings.lowAlert; });
ipcMain.handle("data:clear", async () => { const ses = session.fromPartition("persist:web"); await ses.clearCache(); await ses.clearStorageData(); return true; });
ipcMain.on("open-external", (_e, u) => { if (/^https?:\/\//i.test(String(u))) shell.openExternal(u); });

/* ---------- default browser: Blackwall lists itself in Windows as a browser (for you only, no admin); you pick it in Settings ---------- */
function regBrowser() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  const exe = process.execPath, ico = [path.join(path.dirname(exe), "blackwall-f.ico"), path.join(path.dirname(exe), "blackwall-e.ico"), path.join(path.dirname(exe), "blackwall-c.ico"), path.join(path.dirname(exe), "blackwall-b.ico"), path.join(path.dirname(exe), "blackwall.ico")].find(f => fs.existsSync(f)) || path.join(path.dirname(exe), "blackwall.ico"), cmd = `"${exe}" "%1"`;
  const K = "HKCU\\Software", C = K + "\\Clients\\StartMenuInternet\\Blackwall";
  const rows = [
    [K + "\\Classes\\BlackwallHTML", "", "Blackwall web page"], [K + "\\Classes\\BlackwallHTML", "URL Protocol", ""],
    [K + "\\Classes\\BlackwallHTML\\DefaultIcon", "", ico + ",0"], [K + "\\Classes\\BlackwallHTML\\shell\\open\\command", "", cmd],
    [K + "\\Classes\\BlackwallHTML\\Application", "ApplicationName", "Blackwall"], [K + "\\Classes\\BlackwallHTML\\Application", "ApplicationIcon", ico + ",0"],
    [C, "", "Blackwall"], [C + "\\DefaultIcon", "", ico + ",0"], [C + "\\shell\\open\\command", "", `"${exe}"`],
    [C + "\\Capabilities", "ApplicationName", "Blackwall"], [C + "\\Capabilities", "ApplicationDescription", "Blackwall, a web browser"], [C + "\\Capabilities", "ApplicationIcon", ico + ",0"],
    [C + "\\Capabilities\\URLAssociations", "http", "BlackwallHTML"], [C + "\\Capabilities\\URLAssociations", "https", "BlackwallHTML"],
    [C + "\\Capabilities\\FileAssociations", ".html", "BlackwallHTML"], [C + "\\Capabilities\\FileAssociations", ".htm", "BlackwallHTML"], [C + "\\Capabilities\\FileAssociations", ".pdf", "BlackwallHTML"],
    [C + "\\Capabilities\\StartMenu", "StartMenuInternet", "Blackwall"],
    [K + "\\RegisteredApplications", "Blackwall", "Software\\Clients\\StartMenuInternet\\Blackwall\\Capabilities"]
  ];
  if (settings.regFor === exe) return;   // already done for this copy
  const { execFileSync } = require("child_process");
  try { for (const [key, name, val] of rows) execFileSync("reg.exe", ["add", key].concat(name ? ["/v", name] : ["/ve"], ["/t", "REG_SZ", "/d", val, "/f"]), { windowsHide: true }); settings.regFor = exe; saveSettings(); } catch {}
}
ipcMain.handle("default:open", () => { regBrowser(); shell.openExternal("ms-settings:defaultapps?registeredAppUser=Blackwall"); return true; });
ipcMain.handle("default:is", () => { try { return /blackwall/i.test(require("child_process").execFileSync("reg.exe", ["query", "HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice", "/v", "ProgId"], { windowsHide: true, encoding: "utf8" })); } catch { return false; } });
// a link or file Windows asked Blackwall to open
const argUrl = argv => { for (const a of (argv || []).slice(1)) { if (/^https?:\/\//i.test(a)) return a; if (/\.(html?|pdf)$/i.test(a) && fs.existsSync(a)) return require("url").pathToFileURL(a).href; } return ""; };
let firstUrl = argUrl(process.argv);
ipcMain.handle("start:url", () => { const u = firstUrl; firstUrl = ""; return u; });
app.on("second-instance", (_e, argv) => {
  if (!win) return;
  // opened again (Dusk's button, a shortcut): really come to the front. Windows only lets an app jump in front for a moment
  // while it's "on top", so Blackwall is on top for an instant, then normal again
  if (win.isMinimized()) win.restore();
  win.show(); win.setAlwaysOnTop(true, "screen-saver"); win.moveTop(); win.focus();
  setTimeout(() => { try { win.setAlwaysOnTop(false); win.focus(); } catch {} }, 250);
  const u = argUrl(argv); if (u) send("web:open", { url: u, bg: false });
});
// the Widevine part (Netflix, Spotify and other protected video) comes from this engine's own updater; don't wait on it for long
async function wvReady() { try { const { components } = require("electron"); if (components && components.whenReady) await Promise.race([components.whenReady(), new Promise(r => setTimeout(r, 4000))]); } catch {} }
/* ---------- updates: redcrow-update.js gets new versions from redcrows.app and installs them when you quit.
   The menu's "Check for updates" asks right away. ---------- */
const APP_VER = require("./package.json").version;
let upd = { state: "idle", latest: "" };
async function updCheck() {
  const r = await selfUpd.check();
  upd = r.ready ? { state: "ready", latest: r.ready.version } : r.err ? { state: "error", latest: "", err: r.err } : { state: "current", latest: APP_VER };
  return upd;
}
ipcMain.handle("upd:get", () => Object.assign({ version: APP_VER }, upd));
ipcMain.handle("upd:check", async () => Object.assign({ version: APP_VER }, await updCheck()));
// "Restart Blackwall" (the dark sites switch): with an update waiting, it goes in on the way
ipcMain.on("app:restart", () => { if (!selfUpd.install({ open: true })) app.relaunch(); app.exit(0); });
app.whenReady().then(wvReady).then(async () => { fixShortcuts(); setupSession(); adLoad(); await extSetup(); createWindow(); setTimeout(filtersLoad, 1200); setTimeout(regBrowser, 3000); setTimeout(battRefresh, 2000); setInterval(battRefresh, BATT_EVERY); });
app.on("window-all-closed", () => app.quit());


/* ---------- Chrome extensions (Dec 10 2026) ----------
   electron-chrome-extensions (MIT) gives extensions tabs, toolbar buttons and pop-ups; electron-chrome-web-store (MIT)
   lets the Chrome Web Store's "Add to Chrome" button install into Blackwall. Extensions live in the tabs' session
   (persist:web) and are kept in <userData>\Extensions. Their buttons show in the toolbar (<browser-action-list>). */
let crx = null, crxWs = null;
const EXT_DIR = () => path.join(app.getPath("userData"), "Extensions");
const crxPending = [];   // chrome.tabs.create waits here for the tab it asked for
async function extSetup() {
  const ses = session.fromPartition("persist:web");
  const keep = { handle: ipcMain.handle, on: ipcMain.on };
  ipcMain.handle = ipcRaw.handle; ipcMain.on = ipcRaw.on;
  try {
    const { ElectronChromeExtensions } = require("electron-chrome-extensions");
    crx = new ElectronChromeExtensions({
      session: ses,
      createTab: details => new Promise((res, rej) => {
        const host = win && !win.isDestroyed() ? win : [...wins][0];
        if (!host) return rej(new Error("no window"));
        const t = setTimeout(() => { const i = crxPending.indexOf(p); if (i >= 0) crxPending.splice(i, 1); rej(new Error("tab didn't open")); }, 8000);
        const p = { host, done: wc => { clearTimeout(t); res([wc, host]); } };
        crxPending.push(p);
        sendWc(host.webContents, "web:open", { url: details && details.url ? String(details.url) : "about:blank", bg: details && details.active === false });
      }),
      selectTab: (wc, w) => { const h = wc && !wc.isDestroyed() && wc.hostWebContents; if (h) sendWc(h, "ext:select", wc.id); },
      removeTab: (wc, w) => { const h = wc && !wc.isDestroyed() && wc.hostWebContents; if (h) sendWc(h, "ext:close", wc.id); },
      createWindow: async details => { const w = createWindow(details && details.url ? { url: [].concat(details.url)[0], bounds: {} } : undefined); return w; },
      removeWindow: w => { try { if (w && !w.isDestroyed()) w.close(); } catch {} }
    });
    ElectronChromeExtensions.handleCRXProtocol(session.defaultSession);
    crxWs = require("electron-chrome-web-store");
    await crxWs.installChromeWebStore({ session: ses, extensionsPath: EXT_DIR(), autoUpdate: true, loadExtensions: true });
  } catch (e) { crashLog("extensions", { msg: String(e && e.stack || e).slice(0, 600) }); }
  finally { ipcMain.handle = keep.handle; ipcMain.on = keep.on; }
}
app.on("web-contents-created", (_e, c) => {
  if (c.getType() !== "webview") return;
  setImmediate(() => {
    try {
      if (!crx || c.isDestroyed()) return;
      const host = c.hostWebContents, w = host && BrowserWindow.fromWebContents(host);
      if (!w) return;
      crx.addTab(c, w);
      const i = crxPending.findIndex(p => p.host === w);
      if (i >= 0) { const p = crxPending.splice(i, 1)[0]; p.done(c); }
    } catch {}
  });
});
ipcMain.on("ext:active", (_e, id) => { try { const wc = webContents.fromId(+id); if (crx && wc && !wc.isDestroyed() && wc.getType() === "webview") crx.selectTab(wc); } catch {} });
ipcMain.handle("ext:list", () => {
  try {
    const ses = session.fromPartition("persist:web");
    const all = ses.extensions ? ses.extensions.getAllExtensions() : ses.getAllExtensions();
    return all.map(x => ({ id: x.id, name: x.name, version: x.version, icon: (() => { try { const ic = (x.manifest && x.manifest.icons) || {}; const k = Object.keys(ic).sort((a, b) => b - a)[0]; if (!k) return ""; const f = path.resolve(x.path, String(ic[k]).replace(/^\//, "")); if (!f.startsWith(path.resolve(x.path))) return ""; const im = nativeImage.createFromPath(f); return im.isEmpty() ? "" : im.resize({ width: 32, height: 32 }).toDataURL(); } catch { return ""; } })() }));
  } catch { return []; }
});
ipcMain.handle("ext:remove", async (_e, id) => {
  if (!/^[a-p]{32}$/.test(String(id || ""))) return false;
  try { await crxWs.uninstallExtension(String(id), { session: session.fromPartition("persist:web"), extensionsPath: EXT_DIR() }); return true; }
  catch (e) { try { const ses = session.fromPartition("persist:web"); (ses.extensions || ses).removeExtension(String(id)); return true; } catch { return false; } }
});
