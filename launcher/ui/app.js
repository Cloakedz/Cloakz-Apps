// The launcher's window. It only draws what main.js sends; everything it does goes through rc (preload.js).
const $ = s => document.querySelector(s);
const el = (tag, props, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) k.includes("-") ? e.setAttribute(k, v) : (e[k] = v); e.append(...kids.filter(k => k != null && k !== false)); return e; };
let S = null, cur = localStorage.cur || "", menuOpen = false, drawn = { side: "", main: "" };
const pick = id => { cur = localStorage.cur = id; menuOpen = false; draw(); };
let toastT; const toast = m => { const t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 5000); };
const run = (fn, a) => fn(a).catch(e => toast(e.message));
const mb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? Math.round(n / 1e6) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB";
const day = d => d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";

function draw() {
  if (!S) return;
  const g = S.games.find(x => x.id === cur) || S.games[0] || null; if (g) cur = g.id;
  // redraw only what changed, so focus and scrolling stay where they are
  const side = JSON.stringify([cur, S.games.map(x => [x.id, x.name, x.cover, x.installed, x.update, x.running, x.job && x.job.what])]);
  if (side !== drawn.side) { drawn.side = side; drawList(); }
  const main = JSON.stringify([g && Object.assign({}, g, { job: g.job && g.job.what }), menuOpen, S.settings.creator, !g && S.checking]);
  if (main !== drawn.main) { drawn.main = main; drawGame(g); }
  if (g && g.job) { const p = $(".prog i"); if (p) p.style.transform = `scaleX(${g.job.p})`; }
  $("#check").disabled = S.checking;
  $("#status").textContent = S.checking ? "Checking for updates…" : !S.online ? "Can't reach the update server. You can still play." : S.games.some(x => x.update) ? "" : S.checkedAt ? "Everything is up to date" : "";
  const l = S.launcher, b = $("#self"); b.hidden = !l.latest; b.disabled = !!l.busy; b.textContent = l.busy ? "Updating the launcher…" : "Update launcher to " + l.latest;
}

const tile = g => g.cover ? el("img", { className: "tile", src: g.cover, alt: "" }) : el("span", { className: "tile", "aria-hidden": "true" }, g.name[0].toUpperCase());
function drawList() {
  const focus = document.activeElement?.dataset?.id;
  $("#list").replaceChildren(...S.games.map(g => {
    const note = g.job ? g.job.what + "…" : g.running ? "Playing" : g.update ? "Update ready" : g.installed ? "" : "Not installed";
    const b = el("button", { className: "item" + (g.installed ? "" : " off"), "aria-current": String(g.id === cur), onclick: () => pick(g.id) }, tile(g), el("span", null, el("b", null, g.name), note && el("small", { className: g.update || g.job ? "hot" : "" }, note)));
    b.dataset.id = g.id; return b;
  }));
  if (focus) document.querySelector(`.item[data-id="${focus}"]`)?.focus();
}

function drawGame(g) {
  const m = $("#main");
  if (!g) return m.replaceChildren(S.checking ? "" : el("div", { className: "none" }, el("h1", null, "No games yet"), el("p", null, "Drop a game's .zip, folder or .html anywhere in this window. Drop a newer one later and it replaces the old version, but keeps your saves."), el("button", { className: "go", onclick: () => run(add) }, "Add a game")));
  const go = g.job ? el("button", { className: "go", disabled: true }, g.job.what + "…")
    : !g.installed ? el("button", { className: "go", onclick: () => run(rc.get, g.id) }, "Install")
    : el("button", { className: "go", onclick: () => run(rc.play, g.id) }, g.running ? "Playing" : "Play");
  const items = g.installed && !g.job ? [
    ["Update from a file", () => add()], S.settings.creator && ["Publish an update", () => publish(g)], ["Open its folder", () => rc.folder(g.id)],
    ["Change the picture", () => rc.cover(g.id)], ["Choose what starts it", () => rc.entry(g.id)], ["Remove", () => rc.remove(g.id)]
  ].filter(Boolean) : [];
  const menu = items.length && el("div", { className: "menu" }, el("button", { id: "more", className: "ghost", "aria-label": "More for " + g.name, "aria-expanded": String(menuOpen), onclick: () => { menuOpen = !menuOpen; draw(); $("#more")?.focus(); } }, "⋯"),
    menuOpen && el("div", null, ...items.map(([t, fn]) => el("button", { onclick: () => { menuOpen = false; draw(); run(async () => fn()); } }, t))));
  m.replaceChildren(
    el("div", { className: "art" }, g.cover && el("img", { src: g.cover, alt: "" })),
    el("section", { className: "game" }, el("h1", null, g.name),
      el("div", { className: "meta" }, g.installed ? "Version " + g.version + (g.updated ? ", updated " + day(g.updated) : "") : "Version " + g.latest + (g.size ? ", " + mb(g.size) : "")),
      el("div", { className: "acts" }, go, g.update && !g.job && el("button", { className: "ghost hot", disabled: g.running, onclick: () => run(rc.get, g.id) }, g.running ? "Close the game to update" : "Update to " + g.latest), menu),
      g.job && el("div", { className: "prog" }, el("i")), g.error && el("p", { className: "err", role: "alert" }, g.error),
      g.notes && el("div", { className: "new" }, el("h2", null, "What's new" + (g.update || !g.installed ? " in " + g.latest : "")), el("p", null, g.notes))));
}

/* ---------- dialogs ---------- */
const dlg = $("#dlg");
function form(title, text, fields, okText, onOk) {
  const err = el("p", { className: "err", role: "alert", hidden: true }), ok = el("button", { className: "go", type: "submit" }, okText);
  const f = el("form", { onsubmit: async e => { e.preventDefault(); ok.disabled = true; err.hidden = true; try { await onOk(); dlg.close(); } catch (x) { err.textContent = x.message; err.hidden = false; } ok.disabled = false; } },
    el("h2", null, title), text && el("p", null, text), ...fields, err, el("div", { className: "btns" }, el("button", { type: "button", className: "ghost", onclick: () => dlg.close() }, "Cancel"), ok));
  dlg.replaceChildren(f); if (!dlg.open) dlg.showModal();
}
const field = (t, input) => el("label", { className: "f" }, t, input);

const add = async () => { const f = await rc.pick("file"); if (f) offer(f); };
function offer(f) {
  const which = el("select", null, ...f.games.map(g => el("option", { value: g.id, selected: g.id === f.match }, `Update ${g.name} (you have ${g.version})`)), el("option", { value: "", selected: !f.match }, "Add as a new game"));
  const name = el("input", { value: f.name, maxLength: 60 }), ver = el("input", { spellcheck: false }), nameRow = field("Name", name);
  const sync = () => { const g = f.games.find(x => x.id === which.value); nameRow.hidden = !!g; ver.value = g ? g.next : "1.0.0"; }; which.onchange = sync; sync();
  form(f.base, "An update replaces the game's files and keeps saves.", [f.games.length ? field("What is this?", which) : null, nameRow, field("Version", ver)].filter(Boolean), "Install",
    async () => { const id = await rc.add({ file: f.file, id: which.value, name: name.value, version: ver.value.trim() }); S = await rc.state(); pick(id); });
}
function publish(g) {
  const up = v => { const p = v.split(".").map(Number); while (p.length < 3) p.push(0); p[2]++; return p.join("."); };
  const newer = (a, b) => { a = a.split(".").map(Number); b = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return false; };
  const ver = el("input", { value: !g.latest || newer(g.version, g.latest) ? g.version : up(g.latest), spellcheck: false }), notes = el("textarea", { placeholder: "What changed?" });
  form("Publish " + g.name, "This makes a .zip without your saves, then opens GitHub with the details filled in. Drag the .zip onto that page and press Publish release. Anyone can download it.", [field("Version", ver), field("What's new", notes)], "Make the .zip",
    async () => { const f = await rc.publish({ id: g.id, version: ver.value.trim(), notes: notes.value.trim() }); toast(f + " is in Downloads, Redcrow Games"); });
}
$("#opts").onclick = () => {
  const sw = (k, t, d) => el("label", { className: "c" }, el("input", { type: "checkbox", checked: S.settings[k], onchange: e => rc.set({ k, v: e.target.checked }) }), el("span", null, el("b", null, t), el("small", null, d)));
  dlg.replaceChildren(el("h2", null, "Settings"), el("p", null, "Redcrow Games " + S.launcher.version), sw("auto", "Update games automatically", "Never while you're playing."), sw("creator", "I make these games", "Shows Publish an update in each game's menu."),
    el("div", { className: "btns" }, el("button", { className: "go", onclick: () => dlg.close() }, "Done")));
  dlg.showModal();
};
$("#add").onclick = () => run(add); $("#check").onclick = () => run(rc.check); $("#self").onclick = () => run(rc.self);
document.addEventListener("click", e => { if (menuOpen && !e.target.closest(".menu")) { menuOpen = false; draw(); } });
document.addEventListener("keydown", e => { if (e.key === "Escape" && menuOpen) { menuOpen = false; draw(); $("#more")?.focus(); } });

/* ---------- dropping a file anywhere ---------- */
let over = 0; const isFile = e => [...(e.dataTransfer?.types || [])].includes("Files");
addEventListener("dragenter", e => { if (isFile(e)) { over++; $("#drop").hidden = false; } });
addEventListener("dragleave", e => { if (isFile(e) && --over <= 0) { over = 0; $("#drop").hidden = true; } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); over = 0; $("#drop").hidden = true; const f = e.dataTransfer.files[0]; if (f) run(async () => offer(await rc.dropped(f))); });

rc.onState(s => { S = s; draw(); }); rc.state().then(s => { S = s; draw(); });
