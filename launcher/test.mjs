// Checks the install logic against a made-up GitHub:  node --test launcher/test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const web = new Map();   // address -> what "GitHub" answers
const answer = (url, body) => web.set(url, () => new Response(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)));
const load = Module._load;
Module._load = (name, ...rest) => name === "electron" ? { net: { fetch: async (url, o) => { o?.signal?.throwIfAborted(); return web.get(url)?.(o) ?? new Response("", { status: 404 }); } } } : load(name, ...rest);
const library = createRequire(import.meta.url)("./app/games.js");
console.warn = () => {}; library.pause = 10;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
test.after(() => fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }));
const put = (dir, files) => { for (const [f, data] of Object.entries(files)) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); } return dir; };
let n = 0;
const zip = files => { const dir = put(path.join(temp, "z" + ++n), files), to = dir + ".zip"; execFileSync(path.join(process.env.SystemRoot, "System32/tar.exe"), ["-a", "-cf", to, "-C", dir, "."]); return fs.readFileSync(to); };
const sha = b => "sha256:" + createHash("sha256").update(b).digest("hex");
const ping = fs.readFileSync(path.join(process.env.SystemRoot, "System32/PING.EXE"));   // stands in for a game: runs for a few seconds, then closes
const wait = async (ok, ms = 8000) => { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw Error("waited too long"); await new Promise(r => setTimeout(r, 30)); } };

const repo = (name, more) => ({ name, full_name: "Cloakedz/" + name, default_branch: "main", html_url: "https://github.com/Cloakedz/" + name, homepage: null, description: null, fork: false, archived: false, ...more });
const publish = (name, tag, bytes, { digest = sha(bytes), file = name + "-Windows.zip" } = {}) => {
  answer(`https://x/${name}/${tag}`, bytes);
  answer(`https://api.github.com/repos/Cloakedz/${name}/releases?per_page=5`, [{ draft: false, tag_name: tag, name: `${name} ${tag} · Windows`, published_at: "2027-01-01T00:00:00Z", body: "- **New** map", assets: [{ name: file, size: bytes.length, digest, browser_download_url: `https://x/${name}/${tag}` }] }]);
};
const repos = (...list) => answer("https://api.github.com/users/Cloakedz/repos?per_page=100&sort=pushed", list);
const open = () => library(path.join(temp, "home" + ++n), () => {});
const only = lib => lib.state().games[0];

test("lists new games by itself, and leaves out everything that isn't one", async () => {
  repos(repo("NewGame"), repo("SoonGame", { description: "Later." }), repo("Empty"), repo("Fork", { fork: true, description: "x" }), repo("Old", { archived: true, description: "x" }), repo("Cloakz-Apps", { description: "x" }));
  publish("NewGame", "v1.2", zip({ "NewGame.exe": "x" }));
  answer("https://raw.githubusercontent.com/Cloakedz/NewGame/main/README.md", '<h1 align="center"><img src="docs/logo.png" alt="New &amp; Game"></h1>\r\n\r\n![b](https://img.shields.io/a.svg)\r\n\r\nFight the **big** [boss](https://a.b) &amp; win.\r\n\r\n![s](docs/shot.png)');
  const lib = open(); await lib.refresh();
  const [a, b, ...rest] = lib.state().games;
  assert.equal(rest.length, 0);
  assert.deepEqual([a.version, a.blurb, a.news, a.ready, a.installed], ["v1.2", "Fight the big boss & win.", ["New map"], true, undefined]);
  assert.equal(a.logo, "https://raw.githubusercontent.com/Cloakedz/NewGame/main/docs/logo.png");
  assert.equal(a.art, "https://raw.githubusercontent.com/Cloakedz/NewGame/main/docs/shot.png");
  assert.deepEqual([b.name, b.ready], ["Soon Game", false]);
});

test("installs, plays, updates and uninstalls", async () => {
  repos(repo("Duel"));
  const game = text => zip({ "Duel/Game/Duel.exe": ping, "Duel/Game/note.txt": text, "launcher.json": JSON.stringify({ run: "Duel/Game/Duel.exe", args: ["-n", "3", "127.0.0.1"] }) });
  publish("Duel", "v1.0", game("one"));
  const lib = open(), id = "Cloakedz/Duel", home = path.join(temp, "home" + n, "Games", "Cloakedz-Duel"); await lib.refresh();
  await lib.install(id);
  assert.deepEqual([only(lib).installed, only(lib).update, only(lib).error], ["v1.0", false, undefined]);
  lib.play(id); assert.equal(only(lib).playing, true);
  lib.uninstall(id); await lib.install(id);   // neither may touch a game that is open
  assert.equal(only(lib).installed, "v1.0");
  await wait(() => !only(lib).playing);
  publish("Duel", "v1.1", game("two")); await lib.refresh(true);
  assert.equal(only(lib).update, true);
  await lib.install(id);
  assert.deepEqual([only(lib).installed, only(lib).update], ["v1.1", false]);
  assert.equal(fs.readdirSync(home).length, 2);   // the new version and its record; the old one is gone
  lib.uninstall(id);
  assert.deepEqual([only(lib).installed, fs.existsSync(home)], [undefined, false]);
});

test("a damaged download is thrown away and the installed version stays", async () => {
  repos(repo("Duel")); publish("Duel", "v1.0", zip({ "Duel.exe": "one" }));
  const lib = open(), id = "Cloakedz/Duel"; await lib.refresh(); await lib.install(id);
  publish("Duel", "v2.0", zip({ "Duel.exe": "two" }), { digest: "sha256:" + "0".repeat(64) }); await lib.refresh(true); await lib.install(id);
  assert.match(only(lib).error, /damaged/); assert.equal(only(lib).installed, "v1.0");
});

test("cancel stops the download and leaves nothing behind", async () => {
  repos(repo("Duel")); publish("Duel", "v1.0", zip({ "Duel.exe": "one" }));
  web.set("https://x/Duel/v1.0", o => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(10)); o.signal.addEventListener("abort", () => c.error(o.signal.reason)); } })));
  const lib = open(), id = "Cloakedz/Duel", home = path.join(temp, "home" + n, "Games", "Cloakedz-Duel"); await lib.refresh();
  const going = lib.install(id); await wait(() => lib.busy()); setTimeout(() => lib.cancel(id), 50); await going;
  assert.deepEqual([only(lib).busy, only(lib).error, only(lib).installed], [undefined, undefined, undefined]);
  assert.deepEqual(fs.readdirSync(path.join(temp, "home" + n, "Games", "Cloakedz-Duel")), []);
});

test("a big game in pieces is put together, and a dropped connection carries on", async () => {
  const game = zip({ "Duel.exe": ping }), third = Math.ceil(game.length / 3), pieces = [0, 1, 2].map(i => game.subarray(i * third, (i + 1) * third)), asked = [];
  repos(repo("Duel")); publish("Duel", "v1.0", game);
  answer("https://api.github.com/repos/Cloakedz/Duel/releases?per_page=5", [{ draft: false, tag_name: "v1.0", name: "v1.0", published_at: "2027-01-01T00:00:00Z", body: "", assets: pieces.map((b, i) => ({ name: `Duel-Windows.zip.00${i + 1}`, size: b.length, digest: sha(b), browser_download_url: "https://x/piece" + i })).reverse() }]);
  pieces.forEach((b, i) => web.set("https://x/piece" + i, o => {
    const from = Number(/bytes=(\d+)-/.exec(o.headers.Range ?? "")?.[1] ?? 0); asked.push([i, from]);
    if (i !== 1 || from) return new Response(b.subarray(from), { status: from ? 206 : 200 });
    let sent = false; return new Response(new ReadableStream({ pull(c) { if (sent) c.error(Error("dropped")); else { sent = true; c.enqueue(b.subarray(0, 100)); } } }));
  }));
  const lib = open(), id = "Cloakedz/Duel"; await lib.refresh(); assert.equal(only(lib).size, game.length);
  await lib.install(id);
  assert.deepEqual([only(lib).error, only(lib).installed], [undefined, "v1.0"]);
  assert.deepEqual(asked, [[0, 0], [1, 0], [1, 100], [2, 0]]);
  const at = path.join(temp, "home" + n, "Games", "Cloakedz-Duel"); assert.ok(fs.readFileSync(path.join(at, JSON.parse(fs.readFileSync(path.join(at, "installed.json"))).exe)).equals(ping));
});

test("without internet the saved list still works", async () => {
  repos(repo("Duel")); publish("Duel", "v1.0", zip({ "Duel.exe": "one" }));
  const lib = open(); await lib.refresh(); await lib.install("Cloakedz/Duel");
  web.clear(); web.set("https://api.github.com/users/Cloakedz/repos?per_page=100&sort=pushed", () => { throw Error("offline"); });
  const again = library(path.join(temp, "home" + n), () => {}); await again.refresh(true);
  assert.deepEqual([again.state().offline, only(again).installed], [true, "v1.0"]);
});

test("finds the right program in different kinds of games", () => {
  const made = files => put(path.join(temp, "p" + ++n), files), run = (files, name) => { const dir = made(files), r = library.findProgram(dir, name); return [path.relative(dir, r.exe).replaceAll("\\", "/"), r.args]; };
  assert.deepEqual(run({ "Duskwatch/Game/Godot.exe": "x", "Duskwatch/Game/project.godot": "x" }, "DuskWatch"), ["Duskwatch/Game/Godot.exe", ["--path", "."]]);
  assert.deepEqual(run({ "UnityCrashHandler64.exe": "xxxx", "My Game.exe": "x", "other.exe": "xxx" }, "MyGame"), ["My Game.exe", []]);
  assert.deepEqual(run({ "Windows/Deathwish.exe": "x", "Windows/Engine/Extras/Redist/UEPrereqSetup_x64.exe": "xxxx" }, "DeathWish"), ["Windows/Deathwish.exe", []]);
  assert.deepEqual(run({ "a.exe": "x", "launcher.json": '{"run":"../../evil.exe"}' }, "a"), ["a.exe", []]);
  assert.throws(() => run({ "readme.txt": "x" }, "a"), /no game to start/);
});

test("picks the Windows zip, and never an installer", () => {
  const pick = (...names) => library.pick({ assets: names.map(name => ({ name })) })?.map(p => p.name).join(" ");
  assert.equal(pick("Game.exe", "src.zip", "Game-Windows.zip", "update.json"), "Game-Windows.zip");
  assert.equal(pick("Game-Setup.exe", "Game.exe"), "Game.exe");
  assert.equal(pick("Game-Setup.exe", "notes.txt"), undefined);
  assert.equal(pick("G-Windows.zip.002", "notes.txt", "G-Windows.zip.001", "G-Windows.zip.003"), "G-Windows.zip.001 G-Windows.zip.002 G-Windows.zip.003");
});
