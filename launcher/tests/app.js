// Drives the real launcher against a pretend GitHub.   npm run test:app   (needs Playwright; on Linux run it under xvfb-run)
// SHOTS=folder also saves pictures of each screen.
const { _electron } = require("playwright"), assert = require("assert"), http = require("http"), fs = require("fs"), path = require("path"), os = require("os"), crypto = require("crypto"), zlib = require("zlib");
const yazl = require("yazl"), { pipeline } = require("stream/promises");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "redcrow-app-")), SHOTS = process.env.SHOTS;
const zip = async (name, files) => { const z = new yazl.ZipFile(), f = path.join(tmp, name); for (const [k, v] of Object.entries(files)) z.addBuffer(Buffer.from(v), k); z.end(); await pipeline(z.outputStream, fs.createWriteStream(f)); return f; };
const page = v => `<!doctype html><title>x</title><body style="background:#123;color:#fff;font:40px sans-serif"><script type="module" src="js/game.js?v=${v}"></script>`;
const game = v => `import { n } from "./n.js"; localStorage.runs = +(localStorage.runs || 0) + 1; const big = await (await fetch("data.json.gz")).json(); const part = await fetch("js/n.js", { headers: { Range: "bytes=0-5" } });
document.body.append("v${v} runs " + localStorage.runs + " n" + n + " gz" + big.ok + " part" + part.status + (await part.text()).length + " node" + typeof require);`;
const files = v => ({ "index.html": page(v), "js/game.js": game(v), "js/n.js": "export const n = 7;", "data.json.gz": zlib.gzipSync('{"ok":1}') });

(async () => {
  let releases = [], hits = 0;
  const srv = http.createServer((q, r) => {
    if (q.url.startsWith("/repos/")) { hits++; const b = JSON.stringify(releases), etag = '"' + crypto.createHash("md5").update(b).digest("hex") + '"'; if (q.headers["if-none-match"] === etag) { r.statusCode = 304; return r.end(); } r.setHeader("etag", etag); r.setHeader("content-type", "application/json"); return r.end(b); }
    fs.createReadStream(path.join(tmp, path.basename(q.url))).pipe(r);
  }).listen(0, "127.0.0.1"); await new Promise(r => srv.once("listening", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  const release = async (id, name, v, body) => { const f = await zip(`${id}-${v}.zip`, files(v)), b = fs.readFileSync(f); return { tag_name: `game-${id}-v${v}`, name: `${name} ${v}`, body, published_at: "2026-12-20T12:00:00Z", assets: [{ name: path.basename(f), size: b.length, digest: "sha256:" + crypto.createHash("sha256").update(b).digest("hex"), browser_download_url: base + "/" + path.basename(f) }] }; };
  releases = [await release("dusk-watch", "Dusk Watch", "1.0.0", "First release."), { tag_name: "v2.0.1", name: "Sothis", assets: [] }];

  const env = Object.assign({}, process.env, { REDCROW_GAMES_DATA: tmp, REDCROW_GAMES_API: base });
  const start = () => _electron.launch({ args: [path.join(__dirname, ".."), ...(process.platform === "linux" ? ["--no-sandbox"] : [])], executablePath: require("electron"), env });
  let app = await start(), w = await app.firstWindow(); w.setDefaultTimeout(10000); const bad = []; w.on("pageerror", e => bad.push(e.message)); w.on("console", m => m.type() === "error" && bad.push(m.text()));
  const shot = async n => { if (SHOTS) { await w.waitForTimeout(250); await w.screenshot({ path: path.join(SHOTS, n + ".png") }); } };
  const step = m => console.log("PASS  " + m);
  const playAndRead = async () => { const [g] = await Promise.all([app.waitForEvent("window"), w.click(".go")]); await g.waitForFunction(() => /node/.test(document.body.innerText)); const t = await g.innerText("body"); await w.waitForSelector("small:has-text('Playing')"); return [t.trim(), g]; };
  try {
    await w.waitForSelector("h1:has-text('Dusk Watch')"); await shot("1-not-installed"); step("a published game shows up, ready to install");
    await w.click(".go:has-text('Install')"); await w.waitForSelector(".go:text-is('Play')"); step("it downloads and installs");
    let [t, g] = await playAndRead(); assert.strictEqual(t, "v1.0.0 runs 1 n7 gz1 part2066 nodeundefined"); step("it plays: modules, compressed files and partial reads work, no access to the PC");

    releases.unshift(await release("dusk-watch", "Dusk Watch", "1.1.0", "Night two is here.\nFixed the lantern going out at random."));
    await w.click("#check"); await w.waitForSelector("text=Close the game to update"); await shot("2-playing"); step("an update waits while you're playing");
    await g.close(); await w.waitForSelector("text=Version 1.1.0"); await w.waitForSelector(".go:text-is('Play')"); step("and installs by itself when you close the game");
    [t, g] = await playAndRead(); assert.match(t, /^v1\.1\.0 runs 2 /); await g.close(); await w.waitForSelector("small:has-text('Playing')", { state: "detached" }); step("the new version runs and the save is still there");
    await shot("3-installed");

    // a file from the PC
    const file = await zip("Dusk_Watch-v2.zip", files("1.2.0")), pick = f => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, f);
    await pick(file); await w.click("#add"); await w.waitForSelector("dialog[open]"); assert.strictEqual(await w.inputValue("dialog select"), "dusk-watch"); assert.strictEqual(await w.inputValue("dialog input:visible"), "1.1.1"); await shot("4-update-from-file");
    await w.click("dialog .go"); await w.waitForSelector("text=Version 1.1.1"); [t, g] = await playAndRead(); assert.match(t, /^v1\.2\.0 runs 3 /); await g.close(); step("a newer zip is recognised as the same game and overwrites it, save kept");
    const solo = path.join(tmp, "Moth Lamp.html"); fs.writeFileSync(solo, page(1)); await pick(solo); await w.click("#add"); await w.waitForSelector("dialog[open]"); await w.click("dialog .go"); await w.waitForSelector("h1:has-text('Moth Lamp')"); step("a game that is one .html can be added");

    await pick(path.join(__dirname, "..", "icon.png")); await w.click("#more"); await shot("5-menu"); await w.click("text=Change the picture"); await w.waitForFunction(() => document.querySelector(".art img")?.naturalWidth > 0); await shot("6-picture"); step("your own picture shows");

    // publishing
    await app.evaluate(({ shell, app }, d) => { global.opened = []; shell.openExternal = async u => { global.opened.push(u); }; shell.showItemInFolder = () => {}; app.setPath("downloads", d); }, tmp);
    await w.click("#opts"); await w.click("text=I make these games"); await shot("7-settings"); await w.click("dialog .go"); await w.click(".item:has-text('Dusk Watch')"); await w.click("#more"); await w.click("text=Publish an update"); await w.fill("dialog textarea", "Boss & bugs"); await shot("8-publish");
    await w.fill("dialog input", "1.1.0"); await w.click("dialog .go"); await w.waitForSelector("text=already out"); step("publishing refuses a version that is already out");
    await w.fill("dialog input", "1.2.0"); await w.click("dialog .go"); await w.waitForSelector("dialog", { state: "hidden" });
    const u = new URL((await app.evaluate(() => global.opened))[0]); assert.strictEqual(u.origin + u.pathname, "https://github.com/Cloakedz/Redcrow-Apps/releases/new"); assert.deepStrictEqual(Object.fromEntries(u.searchParams), { tag: "game-dusk-watch-v1.2.0", title: "Dusk Watch 1.2.0", body: "Boss & bugs", prerelease: "1" });
    assert.ok(fs.existsSync(path.join(tmp, "Redcrow Games", "dusk-watch-1.2.0.zip"))); step("publishing packs the game and opens GitHub filled in");

    // offline, after a restart
    await app.close(); srv.closeAllConnections(); srv.close(); app = await start(); w = await app.firstWindow(); w.setDefaultTimeout(10000); w.on("pageerror", e => bad.push(e.message));
    await w.waitForSelector("text=You can still play"); await w.click(".item:has-text('Dusk Watch')"); [t] = await playAndRead(); assert.match(t, /runs 4 /); step("without internet your games are still there and still play");
    assert.deepStrictEqual(bad, []); assert.ok(hits >= 2);
  } catch (e) { process.exitCode = 1; console.log("FAIL  " + (e.stack || e)); await shot("fail").catch(() => {}); if (bad.length) console.log(bad); }
  await app.close().catch(() => {}); srv.close(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
})();
