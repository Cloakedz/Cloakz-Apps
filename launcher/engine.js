// Installs, updates and packs games. No Electron in here, so tests/engine.js can run it on its own.
//
// Every game lives in <root>/<id>/ with a small .redcrow.json next to its files: name, version, what to start, and the
// list of files the game came with. That list is how an update knows what it may overwrite: anything NOT on it was made
// by the game while playing (saves, settings) and is carried over to the new version.
const fs = require("fs"), fsp = fs.promises, path = require("path"), crypto = require("crypto");
const { pipeline } = require("stream/promises"), { Readable, Transform } = require("stream");
const yauzl = require("yauzl"), yazl = require("yazl");

const REC = ".redcrow.json", INFO = "launcher.json";
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TAG_RE = /^game-([a-z0-9]+(?:-[a-z0-9]+)*)-v(\d+(?:\.\d+){0,2})$/;
const VER_RE = /^\d+(\.\d+){0,2}$/;
// saves are the player's even when the game shipped with some: an update never replaces these
const SAVE_RE = /(^|\/)(saves?|saved|savegames?|savedata)\/|\.(sav|save)$/i;
const JUNK_RE = /(^|\/)(\.git|__MACOSX)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
const NOT_THE_GAME = /^(unins|uninstall|setup|install|vc_?redist|dxsetup|dotnet|unitycrashhandler|crashreport|crashpad|ue4prereq|ueprereq|notification_helper|pythonw?\.exe)/i;

const key = p => p.toLowerCase();   // Windows doesn't care about upper and lower case
const slug = s => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f']/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
const verCmp = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const verNext = v => { const p = String(v).split(".").map(n => +n || 0); while (p.length < 3) p.push(0); p[2]++; return p.join("."); };
// "Dusk_Watch-v1.2 (3).zip" -> "Dusk Watch"
const niceName = file => path.basename(file).replace(/\.(zip|html?|exe|py|bat|cmd)$/i, "").replace(/\(\d+\)\s*$/, "").replace(/[_-]+/g, " ").replace(/\s+v?\d+(\.\d+)*\s*$/i, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || "My game";
const readJson = f => { try { const j = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\ufeff/, "")); return j && typeof j === "object" ? j : null; } catch { return null; } };
const exists = f => fs.existsSync(f);
// a path from a file we didn't write: only ever something inside the game's own folder
function inside(dir, rel) { const f = path.resolve(dir, String(rel || "")); return f !== path.resolve(dir) && f.startsWith(path.resolve(dir) + path.sep) ? f : null; }

async function walk(dir, base = "") {
  const out = [];
  for (const e of await fsp.readdir(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? base + "/" + e.name : e.name;
    if (e.isDirectory()) out.push(...await walk(dir, rel)); else if (e.isFile()) out.push(rel);
  }
  return out;
}

function unzip(zip, dir, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    // yauzl itself refuses names with .. in them and absolute paths
    yauzl.open(zip, { lazyEntries: true }, (err, z) => {
      if (err) return reject(new Error("That zip can't be opened. It may be damaged."));
      let done = 0;
      const fail = e => { z.close(); reject(e); };
      z.on("error", fail); z.on("end", resolve);
      z.on("entry", en => {
        onProgress(++done / z.entryCount);
        const to = inside(dir, en.fileName);
        const link = ((en.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
        if (!to || link || JUNK_RE.test(en.fileName)) return z.readEntry();
        if (en.fileName.endsWith("/")) return fsp.mkdir(to, { recursive: true }).then(() => z.readEntry(), fail);
        z.openReadStream(en, async (e, rs) => {
          if (e) return fail(e);
          try { await fsp.mkdir(path.dirname(to), { recursive: true }); await pipeline(rs, fs.createWriteStream(to)); z.readEntry(); } catch (x) { fail(x); }
        });
      });
      z.readEntry();
    });
  });
}

// what to start: what the game says itself, else its web page, else its program
async function findEntry(dir, files, name) {
  const top = f => f.split("/").length, want = slug(name).replace(/-/g, "");
  const best = list => list.sort((a, b) => b.hit - a.hit || a.depth - b.depth || b.size - a.size)[0]?.f || "";
  const rate = re => files.filter(f => re.test(f) && !NOT_THE_GAME.test(path.basename(f))).map(f => {
    let size = 0; try { size = fs.statSync(path.join(dir, f)).size; } catch {}
    return { f, size, depth: top(f), hit: slug(path.basename(f).replace(/\.\w+$/, "")).replace(/-/g, "") === want ? 1 : 0 };
  });
  const rootExe = best(rate(/^[^/]+\.exe$/i)); if (rootExe) return rootExe;
  const idx = files.filter(f => /(^|\/)index\.html?$/i.test(f)).sort((a, b) => top(a) - top(b))[0]; if (idx) return idx;
  const pages = files.filter(f => /^[^/]+\.html?$/i.test(f)); if (pages.length) return best(rate(/^[^/]+\.html?$/i));
  const exe = best(rate(/\.exe$/i)); if (exe) return exe;
  const script = files.filter(f => /^[^/]+\.(bat|cmd)$/i.test(f)); if (script.length === 1) return script[0];
  const py = files.filter(f => /^[^/]+\.py$/i.test(f)), main = py.find(f => /^(main|game|run)\.py$/i.test(f));
  return main || (py.length === 1 ? py[0] : "");
}

// antivirus likes to hold on to new files for a moment, so a rename gets a few tries
async function rename(a, b, tries = 6) {
  for (let i = 1; ; i++) {
    try { return await fsp.rename(a, b); }
    catch (e) { if (i >= tries || !["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"].includes(e.code)) throw e; await new Promise(r => setTimeout(r, 150 * i)); }
  }
}
const rm = d => fsp.rm(d, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });

class Library {
  constructor(root) { this.root = root; fs.mkdirSync(root, { recursive: true }); }
  dir(id) { if (!ID_RE.test(id)) throw new Error("Bad game id."); return path.join(this.root, id); }
  get(id) { const r = readJson(path.join(this.dir(id), REC)); return r && r.id === id ? r : null; }
  list() { return fs.readdirSync(this.root, { withFileTypes: true }).filter(e => e.isDirectory() && ID_RE.test(e.name)).map(e => this.get(e.name)).filter(Boolean); }

  // the PC went off in the middle of an update: put the old version back if the new one never made it into place
  async recover() {
    for (const n of fs.readdirSync(this.root)) {
      if (n.startsWith(".old-")) {
        const id = n.slice(5); if (!ID_RE.test(id)) continue;
        if (this.get(id)) await rm(path.join(this.root, n)).catch(() => {});
        else if (!exists(this.dir(id))) await rename(path.join(this.root, n), this.dir(id)).catch(() => {});
      } else if (n.startsWith(".new-")) await rm(path.join(this.root, n)).catch(() => {});
    }
  }

  // src: a .zip, a folder, or a single file (a game that is one .html). Installs it, or overwrites the version that is there.
  async install({ id, name, version, src, source = "file", notes = "", onProgress = () => {} }) {
    const dir = this.dir(id), old = this.get(id);
    if (!old && exists(dir)) throw new Error("There is already a folder called " + id + " in the games folder.");
    const tmp = path.join(this.root, ".new-" + id + "-" + crypto.randomBytes(4).toString("hex")), out = path.join(tmp, "game");
    const bak = path.join(this.root, ".old-" + id);
    try {
      await fsp.mkdir(out, { recursive: true });
      const st = await fsp.stat(src);
      if (st.isDirectory()) {
        if (inside(src, path.relative(src, this.root)) || path.resolve(src) === path.resolve(this.root)) throw new Error("Pick the game's own folder, not one that holds the launcher's games.");
        for (const f of await walk(src)) {
          if (JUNK_RE.test(f) || f === REC) continue;
          await fsp.mkdir(path.dirname(path.join(out, f)), { recursive: true }); await fsp.copyFile(path.join(src, f), path.join(out, f));
        }
      } else if (/\.zip$/i.test(src)) await unzip(src, out, onProgress);
      else await fsp.copyFile(src, path.join(out, path.basename(src)));

      // zips often hold everything in one folder: that folder is the game
      let game = out;
      for (;;) { const es = await fsp.readdir(game, { withFileTypes: true }); if (es.length === 1 && es[0].isDirectory()) game = path.join(game, es[0].name); else break; }
      await fsp.rm(path.join(game, REC), { force: true });
      const files = await walk(game);
      if (!files.length) throw new Error("There is nothing in it.");

      const info = readJson(path.join(game, INFO)) || {};
      const has = new Map(files.map(f => [key(f), f]));
      const known = e => typeof e === "string" ? has.get(key(e.replace(/\\/g, "/"))) : "";
      const entry = known(info.entry) || (old && known(old.entry)) || await findEntry(game, files, name || info.name || id);

      // carry over what the game made while playing
      if (old) {
        const shipped = new Set((old.files || []).map(key));
        for (const f of await walk(dir)) {
          if (f === REC) continue;
          const save = SAVE_RE.test(f);
          if (!save && (shipped.has(key(f)) || has.has(key(f)))) continue;
          const to = path.join(game, has.get(key(f)) || f);
          await fsp.mkdir(path.dirname(to), { recursive: true }); await fsp.copyFile(path.join(dir, f), to);
        }
      }
      const now = new Date().toISOString();
      const rec = { id, name: name || info.name || (old && old.name) || id, version, entry, source, notes, installed: (old && old.installed) || now, updated: now, files };
      await fsp.writeFile(path.join(game, REC), JSON.stringify(rec));

      // swap: until the very last step the old version is still whole
      if (old) {
        await rm(bak);
        try { await rename(dir, bak); } catch { throw new Error("Close " + old.name + " first, then update."); }
      }
      try { await rename(game, dir); } catch (e) { if (old) await rename(bak, dir); throw e; }
      if (old) await rm(bak).catch(() => {});
      return rec;
    } finally { await rm(tmp).catch(() => {}); }
  }

  set(id, patch) {
    const r = Object.assign(this.get(id), patch), f = path.join(this.dir(id), REC);
    fs.writeFileSync(f + ".tmp", JSON.stringify(r)); fs.renameSync(f + ".tmp", f); return r;
  }

  // a zip of the game as it was shipped, for publishing: never your saves or anything else made while playing
  async pack(id, version, to) {
    const r = this.get(id), dir = this.dir(id); if (!r) throw new Error("That game isn't installed.");
    const z = new yazl.ZipFile();
    let n = 0;
    for (const f of r.files) { if (f === INFO || SAVE_RE.test(f) || JUNK_RE.test(f) || !exists(path.join(dir, f))) continue; z.addFile(path.join(dir, f), f); n++; }
    if (!n) throw new Error("There are no game files to pack.");
    const info = Object.assign({}, readJson(path.join(dir, INFO)), { name: r.name, version, entry: r.entry });
    z.addBuffer(Buffer.from(JSON.stringify(info, null, 1)), INFO); z.end();
    z.on("error", e => z.outputStream.destroy(e));
    await pipeline(z.outputStream, fs.createWriteStream(to));
    return to;
  }
}

// GitHub's list of releases -> the newest version of each game, and of the launcher itself
function readFeed(releases) {
  const games = {}; let launcher = null;
  for (const r of Array.isArray(releases) ? releases : []) {
    if (!r || r.draft) continue;
    const tag = String(r.tag_name || ""), assets = r.assets || [];
    const pick = re => { const a = assets.find(x => re.test(x.name) && x.state !== "starter"); return a && { url: a.browser_download_url, size: a.size, sha256: /^sha256:([0-9a-f]{64})$/.exec(a.digest || "")?.[1] || "" }; };
    const g = TAG_RE.exec(tag), l = /^launcher-v(\d+\.\d+\.\d+)$/.exec(tag);
    if (g) {
      const file = pick(/\.zip$/i); if (!file) continue;   // published before the zip was attached
      const have = games[g[1]]; if (have && verCmp(have.version, g[2]) >= 0) continue;
      games[g[1]] = Object.assign(file, { id: g[1], version: g[2], name: String(r.name || "").replace(/\s+v?\d+(\.\d+)*\s*$/i, "").trim() || g[1], notes: String(r.body || "").slice(0, 4000), date: r.published_at || "" });
    } else if (l) { const file = pick(/^Redcrow-Games-Setup\.exe$/i); if (file && (!launcher || verCmp(l[1], launcher.version) > 0)) launcher = Object.assign(file, { version: l[1] }); }
  }
  return { games, launcher };
}

// downloads to a file and checks that it is exactly what was published
async function download(fetch, item, to, onProgress = () => {}) {
  const stop = new AbortController(); let timer;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop.abort(), 60000); };
  alive();
  try {
    const r = await fetch(item.url, { signal: stop.signal });
    if (!r.ok || !r.body) throw new Error("The download didn't start (" + r.status + ").");
    const h = crypto.createHash("sha256"); let got = 0;
    await pipeline(Readable.fromWeb(r.body), new Transform({ transform(c, _e, cb) { alive(); got += c.length; h.update(c); onProgress(item.size ? Math.min(1, got / item.size) : 0); cb(null, c); } }), fs.createWriteStream(to));
    if ((item.size && got !== item.size) || (item.sha256 && h.digest("hex") !== item.sha256)) throw new Error("The download was damaged. Try again.");
  } catch (e) { await fsp.rm(to, { force: true }); throw stop.signal.aborted ? new Error("The download stopped. Check your internet and try again.") : e; }
  finally { clearTimeout(timer); }
}

module.exports = { Library, readFeed, download, slug, niceName, verCmp, verNext, inside, ID_RE, VER_RE };
