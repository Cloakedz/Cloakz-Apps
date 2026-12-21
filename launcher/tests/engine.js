// Checks the part that touches people's files.   npm test
const assert = require("assert"), fs = require("fs"), path = require("path"), os = require("os"), http = require("http"), crypto = require("crypto");
const yazl = require("yazl"), { pipeline } = require("stream/promises");
const E = require("../engine.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "redcrow-games-"));
let n = 0, box = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log("PASS  " + name); } catch (e) { console.log("FAIL  " + name + "\n      " + (e.stack || e)); process.exitCode = 1; } };
const lib = () => new E.Library(path.join(tmp, "lib" + ++box));
const put = (dir, files) => { for (const [f, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), v); } return dir; };
const zip = async (files, raw) => { const z = new yazl.ZipFile(), f = path.join(tmp, "z" + ++box + ".zip"); for (const [k, v] of Object.entries(files)) z.addBuffer(Buffer.from(v), k); z.end(); await pipeline(z.outputStream, fs.createWriteStream(f)); if (raw) fs.writeFileSync(f, raw(fs.readFileSync(f))); return f; };
const read = (L, id, f) => { try { return fs.readFileSync(path.join(L.dir(id), f), "utf8"); } catch { return null; } };
const left = L => fs.readdirSync(L.root).filter(x => x.startsWith("."));

(async () => {
  await t("installs a zip, looks inside its one top folder and finds the page to start", async () => {
    const L = lib(), r = await L.install({ id: "dusk-watch", name: "Dusk Watch", version: "1.0.0", src: await zip({ "dusk-watch/index.html": "v1", "dusk-watch/js/a.js": "a" }) });
    assert.strictEqual(r.entry, "index.html"); assert.strictEqual(read(L, "dusk-watch", "js/a.js"), "a"); assert.deepStrictEqual(left(L), []);
  });
  await t("an update overwrites the game, removes files it dropped, keeps what playing made", async () => {
    const L = lib();
    await L.install({ id: "g", name: "G", version: "1.0.0", src: await zip({ "G.exe": "v1", "old.dll": "x", "config.ini": "default", "saves/slot0.dat": "starter" }) });
    put(L.dir("g"), { "progress.dat": "level 9", "saves/slot0.dat": "mine", "saves/slot1.dat": "mine too", "config.ini": "changed" });
    const r = await L.install({ id: "g", version: "1.1.0", src: await zip({ "G.exe": "v2", "new.dll": "y", "config.ini": "default2", "saves/slot0.dat": "starter2" }) });
    assert.strictEqual(r.version, "1.1.0"); assert.strictEqual(r.name, "G");
    assert.strictEqual(read(L, "g", "G.exe"), "v2"); assert.strictEqual(read(L, "g", "old.dll"), null); assert.strictEqual(read(L, "g", "new.dll"), "y");
    assert.strictEqual(read(L, "g", "config.ini"), "default2");
    assert.strictEqual(read(L, "g", "progress.dat"), "level 9"); assert.strictEqual(read(L, "g", "saves/slot0.dat"), "mine"); assert.strictEqual(read(L, "g", "saves/slot1.dat"), "mine too");
    // and still there one update later
    await L.install({ id: "g", version: "1.2.0", src: await zip({ "G.exe": "v3" }) });
    assert.strictEqual(read(L, "g", "progress.dat"), "level 9"); assert.strictEqual(read(L, "g", "saves/slot0.dat"), "mine");
  });
  await t("a broken or empty update leaves the old version alone", async () => {
    const L = lib(); await L.install({ id: "g", name: "G", version: "1.0.0", src: await zip({ "index.html": "v1" }) });
    const cut = await zip({ "index.html": "v2".repeat(5000), "b.js": "b" }, b => b.subarray(0, b.length >> 1));
    await assert.rejects(L.install({ id: "g", version: "2.0.0", src: cut }), /can't be opened/);
    await assert.rejects(L.install({ id: "g", version: "2.0.0", src: await zip({}) }), /nothing in it/);
    assert.strictEqual(L.get("g").version, "1.0.0"); assert.strictEqual(read(L, "g", "index.html"), "v1"); assert.deepStrictEqual(left(L), []);
  });
  await t("if the new version can't be moved in, the old one goes back", async () => {
    const L = lib(); await L.install({ id: "g", name: "G", version: "1.0.0", src: await zip({ "index.html": "v1" }) });
    const real = fs.promises.rename; fs.promises.rename = async (a, b) => { if (a.includes(".new-")) throw Object.assign(new Error("disk trouble"), { code: "EIO" }); return real(a, b); };
    try { await assert.rejects(L.install({ id: "g", version: "2.0.0", src: await zip({ "index.html": "v2" }) }), /disk trouble/); } finally { fs.promises.rename = real; }
    assert.strictEqual(read(L, "g", "index.html"), "v1"); assert.strictEqual(L.get("g").version, "1.0.0");
  });
  await t("a game that is open can't be updated, and says so", async () => {
    const L = lib(); await L.install({ id: "g", name: "Dusk Watch", version: "1.0.0", src: await zip({ "index.html": "v1" }) });
    const real = fs.promises.rename; fs.promises.rename = async () => { throw Object.assign(new Error("busy"), { code: "EBUSY" }); };
    try { await assert.rejects(L.install({ id: "g", version: "2.0.0", src: await zip({ "index.html": "v2" }) }), /Close Dusk Watch first/); } finally { fs.promises.rename = real; }
    assert.strictEqual(read(L, "g", "index.html"), "v1");
  });
  await t("power cut in the middle of an update: the old version comes back", async () => {
    const L = lib(); await L.install({ id: "g", name: "G", version: "1.0.0", src: await zip({ "index.html": "v1" }) });
    fs.renameSync(L.dir("g"), path.join(L.root, ".old-g")); fs.mkdirSync(path.join(L.root, ".new-g-1234", "game"), { recursive: true });
    await L.recover(); assert.strictEqual(L.get("g").version, "1.0.0"); assert.deepStrictEqual(left(L), []);
  });
  await t("a zip can't write outside the game's folder", async () => {
    const L = lib(), evil = await zip({ "index.html": "x", "aa/evil.txt": "boo" }, b => Buffer.from(b.toString("latin1").replaceAll("aa/evil.txt", "../evil.txt"), "latin1"));
    await assert.rejects(L.install({ id: "g", name: "G", version: "1.0.0", src: evil })); assert.ok(!fs.existsSync(path.join(L.root, "evil.txt"))); assert.strictEqual(L.get("g"), null);
    await L.install({ id: "h", name: "H", version: "1.0.0", src: await zip({ "index.html": "x", "launcher.json": JSON.stringify({ entry: "../../../bin/sh" }) }) });
    assert.strictEqual(L.get("h").entry, "index.html");
    assert.throws(() => L.dir("../x")); assert.strictEqual(E.inside("/a/b", "../c"), null);
  });
  await t("a folder, or a game that is one .html, works too", async () => {
    const L = lib(), d = put(path.join(tmp, "folder"), { "index.html": "x", ".git/config": "secret", "assets/a.png": "p" });
    const r = await L.install({ id: "f", name: "F", version: "1.0.0", src: d }); assert.deepStrictEqual(r.files.sort(), ["assets/a.png", "index.html"]);
    const one = path.join(tmp, "Dusk_Watch.html"); fs.writeFileSync(one, "x");
    assert.strictEqual((await L.install({ id: "o", name: "O", version: "1.0.0", src: one })).entry, "Dusk_Watch.html");
  });
  await t("finds what to start: Unity, Unreal-style, Python, and asks when unsure", async () => {
    const L = lib(), go = async (id, name, files) => (await L.install({ id, name, version: "1.0.0", src: await zip(Object.fromEntries(files.map(f => [f, "x"]))) })).entry;
    assert.strictEqual(await go("u", "Dusk Watch", ["UnityCrashHandler64.exe", "DuskWatch.exe", "DuskWatch_Data/a", "docs/index.html"]), "DuskWatch.exe");
    assert.strictEqual(await go("n", "Dusk", ["readme.txt", "Win/Bin/Dusk.exe"]), "Win/Bin/Dusk.exe");
    assert.strictEqual(await go("p", "Snake", ["main.py", "enemy.py"]), "main.py");
    assert.strictEqual(await go("q", "Odd", ["one.txt", "two.txt"]), "");
  });
  await t("a published zip holds the game but not your saves", async () => {
    const L = lib(); await L.install({ id: "g", name: "Dusk Watch", version: "1.0.0", src: await zip({ "index.html": "v1", "a.js": "a" }) });
    put(L.dir("g"), { "saves/me.dat": "private", "log.txt": "private" });
    const M = lib(), r = await M.install({ id: "g", version: "1.0.1", src: await L.pack("g", "1.0.1", path.join(tmp, "pack.zip")) });
    assert.strictEqual(r.name, "Dusk Watch"); assert.deepStrictEqual(r.files.sort(), ["a.js", "index.html", "launcher.json"]);
  });
  await t("reads GitHub's releases: newest of each game, ignores the other apps", () => {
    const rel = (tag, name, file, x) => Object.assign({ tag_name: tag, name, body: "notes", assets: file ? [{ name: file, size: 3, browser_download_url: "https://x/" + file, digest: "sha256:" + "a".repeat(64) }] : [] }, x);
    const f = E.readFeed([rel("game-dusk-watch-v1.9.0", "Dusk Watch 1.9.0", "a.zip"), rel("game-dusk-watch-v1.10.0", "Dusk Watch 1.10.0", "b.zip"), rel("game-dusk-watch-v2.0.0", "Dusk Watch 2.0.0"), rel("game-dusk-watch-v3.0.0", "x", "c.zip", { draft: true }),
      rel("v2.0.1", "Sothis 2.0.1", "Sothis-Setup.exe"), rel("launcher-v1.0.2", "Launcher", "Redcrow-Games-Setup.exe"), rel("game-../x-v1.0.0", "bad", "a.zip")]);
    assert.deepStrictEqual(Object.keys(f.games), ["dusk-watch"]); assert.strictEqual(f.games["dusk-watch"].version, "1.10.0"); assert.strictEqual(f.games["dusk-watch"].name, "Dusk Watch"); assert.strictEqual(f.launcher.version, "1.0.2");
    assert.deepStrictEqual(E.readFeed({ message: "rate limited" }), { games: {}, launcher: null });
  });
  await t("a download that isn't what was published is thrown away", async () => {
    const s = http.createServer((q, r) => { if (q.url === "/no") { r.statusCode = 404; return r.end(); } r.end("hello"); }).listen(0); await new Promise(r => s.once("listening", r));
    const url = "http://127.0.0.1:" + s.address().port + "/", to = path.join(tmp, "dl"), sha256 = crypto.createHash("sha256").update("hello").digest("hex");
    try {
      await E.download(fetch, { url, size: 5, sha256 }, to); assert.strictEqual(fs.readFileSync(to, "utf8"), "hello");
      await assert.rejects(E.download(fetch, { url, size: 5, sha256: "0".repeat(64) }, to), /damaged/); assert.ok(!fs.existsSync(to));
      await assert.rejects(E.download(fetch, { url, size: 9 }, to), /damaged/); await assert.rejects(E.download(fetch, { url: url + "no" }, to), /404/);
    } finally { s.closeAllConnections(); s.close(); }
  });
  await t("names and versions", () => {
    assert.strictEqual(E.niceName("C:\\x\\Dusk_Watch-v1.2 (3).zip".split("\\").pop()), "Dusk Watch"); assert.strictEqual(E.niceName("DuskWatch.html"), "Dusk Watch");
    assert.strictEqual(E.slug("Dusk Watch!"), "dusk-watch"); assert.ok(E.verCmp("1.10", "1.9.9") > 0); assert.strictEqual(E.verNext("1.0"), "1.0.1");
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(n + " passed");
})();
