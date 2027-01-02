/* The games: lists them from GitHub, installs them, updates them and starts them.
   A game is any public repository on the accounts below. Its name, words and picture come from its README (first
   heading, first paragraph, first picture). Its files are the Windows .zip (or a plain .exe) on its newest release.
   GitHub takes at most 2 GB a file, so a bigger .zip is uploaded in pieces: Game-Windows.zip.001, .002 and so on. */
const accounts = ["Cloakedz"];     // more GitHub accounts go here
const skip = ["Cloakz-Apps"];      // repositories that aren't games

const { net } = require("electron");
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawn, execFile } = require("child_process");
const { once } = require("events");

const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", JSON.stringify(data)); fs.renameSync(file + ".tmp", file); };
const read = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const say = message => Object.assign(Error(message), { plain: true });   // an error written for the player

/* ---------- reading GitHub ---------- */
const get = async (url, as = "json") => {
  const r = await net.fetch(url, { headers: { "Cache-Control": "no-cache" } });
  if (r.status === 404) return null;
  if (!r.ok) throw Error(`${r.status} from ${url}`);
  return r[as]();
};
const letters = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const plain = md => md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]+>/g, "")
  .replace(/[*`]+|__/g, "").replace(/&(#39|\w+);/g, (all, name) => letters[name] ?? all).replace(/\s+/g, " ").trim();
function readReadme(text, raw) {
  const md = text.replace(/\r/g, ""), head = md.match(/<h1[^>]*>[\s\S]*?<\/h1>|^# +.+$/im)?.[0] ?? "", body = md.replace(head, "");
  const picture = s => [...s.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]*?\ssrc=["']([^"']+)/gi)].map(m => m[1] ?? m[2])
    .filter(src => !/badge|shields\.io/i.test(src)).map(src => new URL(src.replace(/^\//, ""), raw).href).find(src => src.startsWith("https://"));
  return {
    name: plain(head.replace(/^# +/, "")) || head.match(/alt=["']([^"']+)|!\[([^\]]+)/)?.slice(1).find(Boolean),
    logo: picture(head), art: picture(body),
    blurb: body.split(/\n\s*\n/).map(b => b.trim()).filter(b => !/^(#|>|\||<|```|[-*+] |\d+\. )/.test(b)).map(plain).find(Boolean),
  };
}
// the file to install, as a list of its pieces: a .zip (one with "win" in its name first), or an .exe that isn't itself an installer
const pick = release => {
  const end = e => release.assets.filter(a => a.name.toLowerCase().endsWith(e)), zips = [...end(".zip"), ...end(".zip.001")];
  const first = zips.find(a => /win/i.test(a.name)) ?? zips[0] ?? end(".exe").find(a => !/setup|install/i.test(a.name));
  if (!first?.name.endsWith(".001")) return first && [first];
  const pieces = [];
  for (let a = first; a; a = release.assets.find(b => b.name === first.name.slice(0, -3) + String(pieces.length + 1).padStart(3, "0"))) pieces.push(a);
  return pieces;
};
async function readGame(repo) {
  const raw = `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/`;
  const [releases, text] = await Promise.all([get(`https://api.github.com/repos/${repo.full_name}/releases?per_page=5`), get(raw + "README.md", "text")]);
  const release = (releases ?? []).find(r => !r.draft && pick(r)), pieces = release && pick(release), readme = readReadme(text ?? "", raw);
  return {
    id: repo.full_name, ...readme,
    name: readme.name || repo.name.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"),
    blurb: readme.blurb || repo.description,
    page: /^https:\/\//.test(repo.homepage) ? repo.homepage : repo.html_url,
    ...(release && {
      tag: release.tag_name, version: release.name?.match(/v?\d+(\.\d+)+/i)?.[0] ?? release.tag_name, date: release.published_at,
      file: {
        name: pieces[0].name.replace(/\.001$/, ""), size: pieces.reduce((sum, p) => sum + p.size, 0),
        pieces: pieces.map(p => ({ url: p.browser_download_url, size: p.size, sha256: /^sha256:([0-9a-f]{64})$/.exec(p.digest)?.[1] })),
      },
      news: [...(release.body ?? "").matchAll(/^\s*[-*+] +(.+)$/gm)].map(m => plain(m[1])).slice(0, 4),
    }),
  };
}
async function readAll() {
  const repos = (await Promise.all(accounts.map(a => get(`https://api.github.com/users/${a}/repos?per_page=100&sort=pushed`)))).flatMap(list => list ?? []);
  const found = await Promise.all(repos.filter(r => !r.fork && !r.archived && !r.name.startsWith(".") && !skip.includes(r.name)).map(readGame));
  return found.filter(g => g.file || g.blurb).sort((a, b) => !!b.file - !!a.file || (b.date ?? "").localeCompare(a.date ?? ""));   // an empty new repository stays hidden
}

/* ---------- finding the program to start in an unpacked game ---------- */
function findProgram(dir, name) {
  const told = read(path.join(dir, "launcher.json"));   // a game can say it itself: { "run": "Game/My Game.exe", "args": ["-windowed"] }
  if (told?.run) {
    const exe = path.resolve(dir, told.run);
    if (exe.startsWith(dir + path.sep) && fs.existsSync(exe)) return { exe, args: (told.args ?? []).map(String) };
  }
  const found = [], simple = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const look = (at, depth) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      const full = path.join(at, e.name);
      if (e.isDirectory() && depth < 4) look(full, depth + 1);
      else if (e.isFile() && /\.exe$/i.test(e.name) && !/unins|setup|redist|prereq|crash|helper|console/i.test(e.name))
        found.push({ exe: full, depth, named: simple(e.name).includes(simple(name)), size: fs.statSync(full).size });
    }
  };
  look(dir, 0);
  const best = found.sort((a, b) => a.depth - b.depth || b.named - a.named || b.size - a.size)[0];
  if (!best) throw say("This release has no game to start in it.");
  // Godot games can ship the engine next to the project
  return { exe: best.exe, args: fs.existsSync(path.join(path.dirname(best.exe), "project.godot")) ? ["--path", "."] : [] };
}

/* ---------- the library ---------- */
module.exports = function library(home, changed) {
  const LIST = path.join(home, "games.json"), ROOT = path.join(home, "Games");
  const folder = id => path.join(ROOT, id.replace(/[^\w.-]+/g, "-")), record = id => path.join(folder(id), "installed.json");
  const installed = id => { const r = read(record(id)); return r && fs.existsSync(path.join(folder(id), r.exe)) ? r : null; };
  const jobs = new Map(), errors = new Map(), playing = new Set();
  let list = read(LIST)?.games ?? [], at = read(LIST)?.at ?? 0, offline = false, checking = null;

  // deletes a folder whole or not at all: renaming it fails while a game in it is still open
  const remove = dir => { const gone = dir.replace(/\.removed$/, "") + ".removed"; if (gone !== dir) fs.renameSync(dir, gone); fs.rmSync(gone, { recursive: true, force: true }); };
  // what an interrupted download or an old version left behind
  const tidy = id => {
    const keep = read(record(id))?.dir; let all = [];
    try { all = fs.readdirSync(folder(id)); } catch {}
    for (const e of all) if (e !== "installed.json" && e !== keep) try { remove(path.join(folder(id), e)); } catch {}
  };
  for (const g of list) tidy(g.id);

  const state = () => ({
    offline, checking: !!checking,
    games: list.map(g => {
      const have = installed(g.id);
      return { ...g, file: undefined, size: g.file?.size, ready: !!g.file, installed: have?.version, update: !!have && !!g.file && have.tag !== g.tag, playing: playing.has(g.id), error: errors.get(g.id), ...jobs.get(g.id)?.show };
    }),
  });
  const find = id => list.find(g => g.id === id);

  // GitHub lets each player ask 60 times an hour, so the saved list is used for ten minutes unless they press the button
  async function refresh(force) {
    if (checking) return checking;
    if (!force && Date.now() - at < 10 * 60e3) return;
    checking = (async () => {
      try { list = await readAll(); at = Date.now(); offline = false; write(LIST, { at, games: list }); }
      catch (e) { offline = true; console.warn(e.message); }
    })();
    changed(); await checking; checking = null; changed();
  }

  async function download(file, to, signal, progress) {
    const out = fs.createWriteStream(to), failed = once(out, "error").then(([e]) => { throw Object.assign(e, { disk: true }); });
    failed.catch(() => {});
    let total = 0;
    try {
      for (const piece of file.pieces) {   // one after the other into the same file
        const hash = crypto.createHash("sha256");
        for (let got = 0, tries = 0; got < piece.size;) {   // a dropped connection carries on where it stopped
          const before = got;
          try {
            const r = await net.fetch(piece.url, { signal, headers: got ? { Range: `bytes=${got}-` } : {} });
            if (r.status !== (got ? 206 : 200) || !r.body) throw say("GitHub couldn't send the download. Try again in a minute.");
            for await (const bytes of r.body) {
              hash.update(bytes); got += bytes.length; total += bytes.length; progress(total);
              if (!out.write(bytes)) await Promise.race([once(out, "drain"), failed]);
            }
            if (got < piece.size) throw Error("the connection closed early");
          } catch (e) {
            tries = got > before ? 1 : tries + 1;
            if (signal.aborted || e.disk || tries > 4) throw e;
            await new Promise(next => setTimeout(next, module.exports.pause));
          }
        }
        if (piece.sha256 && hash.digest("hex") !== piece.sha256) throw say("The download was damaged, so it was thrown away. Try again.");
      }
      await Promise.race([new Promise(done => out.end(done)), failed]);
    } finally { out.destroy(); }
    if (total !== file.size) throw say("The download was damaged, so it was thrown away. Try again.");
  }

  async function install(id) {
    const g = find(id);
    if (!g?.file || jobs.has(id) || playing.has(id)) return;
    const stop = new AbortController(), job = { stop, show: { busy: "Downloading", percent: 0 } }, dir = g.tag.replace(/[^\w.-]+/g, "-") + "-" + Date.now().toString(36);
    const home = folder(id), part = path.join(home, "download.part"), stage = path.join(home, dir);
    jobs.set(id, job); errors.delete(id); changed();
    try {
      fs.mkdirSync(stage, { recursive: true });
      const disk = fs.statfsSync(home);
      if (disk.bavail * disk.bsize < g.file.size * 2.5) throw say(`Not enough space. Free up ${Math.ceil(g.file.size * 2.5 / 1e9)} GB and try again.`);
      await download(g.file, part, stop.signal, got => {
        const percent = Math.floor(got / g.file.size * 100);
        if (percent !== job.show.percent) { job.show = { busy: "Downloading", percent }; changed(); }
      });
      job.show = { busy: "Unpacking" }; changed();
      if (/\.zip$/i.test(g.file.name)) {
        // Windows' own tar reads .zip files, and refuses paths that point outside the folder
        await new Promise((done, fail) => execFile(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", part, "-C", stage], { windowsHide: true, signal: stop.signal }, e => e ? fail(e.name === "AbortError" ? e : say("The game couldn't be unpacked. Check your free space and try again.")) : done()));
        fs.rmSync(part, { force: true });
      } else fs.renameSync(part, path.join(stage, path.basename(g.file.name)));
      const run = findProgram(stage, id.split("/")[1]);
      write(record(id), { tag: g.tag, version: g.version, dir, exe: path.relative(home, run.exe), args: run.args });   // from here on, this version is the one that plays
    } catch (e) {
      if (!stop.signal.aborted) { errors.set(id, e.plain ? e.message : e.code === "ENOSPC" ? "Your disk is full. Free up some space and try again." : "The install didn't finish. Check your internet and try again."); console.warn(id, e.message); }
    } finally { jobs.delete(id); tidy(id); changed(); }
  }

  function play(id) {
    const have = installed(id);
    if (!have || jobs.has(id) || playing.has(id)) return;
    const exe = path.join(folder(id), have.exe), env = { ...process.env }; delete env.CLOAKZ_HOME;
    errors.delete(id);
    const game = spawn(exe, have.args, { cwd: path.dirname(exe), detached: true, stdio: "ignore", env });
    const over = () => { playing.delete(id); changed(); };
    game.once("error", () => { errors.set(id, "The game couldn't start. Uninstall it, then install it again."); over(); });
    game.once("exit", over);
    game.unref();   // the game keeps going if the launcher is closed
    playing.add(id); changed();
  }

  function uninstall(id) {
    if (jobs.has(id) || playing.has(id) || !installed(id)) return;
    errors.delete(id);
    try { remove(folder(id)); } catch { errors.set(id, "Close the game first, then uninstall it."); }
    changed();
  }

  return { state, refresh, install, play, uninstall, find, cancel: id => jobs.get(id)?.stop.abort(), busy: () => jobs.size > 0 };
};
module.exports.readReadme = readReadme;
module.exports.findProgram = findProgram;
module.exports.pick = pick;
module.exports.pause = 3000;   // between two tries of a dropped download
