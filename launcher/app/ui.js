// Draws the launcher. Everything that came from GitHub goes in as text, never as HTML.
const $ = id => document.getElementById(id), act = (action, id) => launcher.act(action, id).then(draw);
const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k || k === 0)); return e; };
const image = (src, className = "", alt = "") => src && el("img", { className, alt, draggable: false,
  onload() { this.classList.toggle("wide", this.naturalWidth > this.naturalHeight * 1.3); },   // screenshots fill the stage, characters fit inside it
  onerror() { alt ? this.replaceWith(alt) : this.remove(); }, src });
const mb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(n / 1e6)) + " MB";
let picked, drawn = {};

function buttons(g) {
  const b = (text, action, className = "") => el("button", { className, textContent: text, onclick: () => act(action, g.id) });
  if (g.busy) return [b("Cancel", "cancel")];
  if (g.playing) return [el("button", { className: "main", disabled: true, textContent: "Playing" })];
  const page = b("Game page", "page");
  if (!g.installed) return [g.ready ? b("Install", "install", "main") : el("button", { className: "main", disabled: true, textContent: "Coming soon" }), page];
  return [...(g.update ? [b("Update", "install", "main"), b("Play", "play")] : [b("Play", "play", "main")]), page, b("Uninstall", "uninstall", "quiet")];
}
const line = g => g.busy ? g.busy + (g.percent >= 0 ? ` ${g.percent}%` : "") : g.playing ? "Playing" : g.update ? "Update available" : g.installed ? "Installed" : g.ready ? "Not installed" : "Coming soon";
function facts(g) {
  if (g.error) return g.error;
  if (g.busy) return g.percent >= 0 ? `Downloading ${mb(g.size * g.percent / 100)} of ${mb(g.size)}` : "Unpacking the game";
  if (g.update) return `You have ${g.installed}. ${g.version} is out (${mb(g.size)}).`;
  return [g.installed || g.version, g.installed ? "Up to date" : g.size && mb(g.size), g.date && "Released " + new Date(g.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })].filter(Boolean).join(" · ");
}

function draw(s) {
  const g = s.games.find(x => x.id === picked) ?? s.games.find(x => x.installed) ?? s.games[0];
  picked = g?.id;
  // redraw a part only when it changed, so buttons keep their focus and pictures don't blink
  const part = (name, data, paint) => { const now = JSON.stringify(data); if (drawn[name] !== now) { drawn[name] = now; paint(); } };
  part("shelf", [picked, s.games.map(x => [x.id, x.name, x.art, x.logo, line(x)])], () => {
    const had = $("shelf").contains(document.activeElement);
    $("shelf").replaceChildren(...s.games.map(x => {
      const b = el("button", { onclick: () => { picked = x.id; act("state"); } }, el("span", { className: "thumb" }, image(x.art || x.logo)), el("span", {}, el("b", { textContent: x.name }), el("small", { textContent: line(x) })));
      if (x === g) b.setAttribute("aria-current", "true");
      return b;
    }));
    if (had) $("shelf").querySelector("[aria-current]")?.focus();
  });
  part("stage", g ? [g.id, g.name, g.logo, g.art, g.blurb, g.version, g.news] : [s.offline, s.checking], () => $("stage").replaceChildren(...(g ? [
    el("div", { className: "art" }, image(g.art, "glow"), image(g.art, "shot")),
    el("div", { className: "info" },
      el("h2", {}, image(g.logo, "logo", g.name) || g.name), el("p", { textContent: g.blurb ?? "" }),
      el("div", { id: "actions" }), el("progress", { id: "bar", max: 100 }), el("small", { id: "facts" })),
    g.news?.length ? el("section", {}, el("h3", { textContent: "What’s new in " + g.version }), el("ul", {}, ...g.news.map(textContent => el("li", { textContent })))) : "",
  ] : [el("p", { className: "empty", textContent: s.checking ? "Getting the games…" : s.offline ? "GitHub can’t be reached. Check your internet, then press Check for updates." : "No games yet." })])));
  if (g) {
    part("actions", [g.id, g.name, g.logo, g.art, g.blurb, g.version, g.news, !!g.busy, g.playing, g.installed, g.update, g.ready], () => $("actions").replaceChildren(...buttons(g)));
    $("bar").hidden = !g.busy; if (g.percent >= 0) $("bar").value = g.percent; else $("bar").removeAttribute("value");
    $("facts").textContent = facts(g); $("facts").className = g.error ? "bad" : "";
  }
  $("refresh").disabled = s.checking; $("refresh").textContent = s.checking ? "Checking…" : "Check for updates";
  $("about").textContent = (s.offline ? "Offline · " : "") + "Launcher " + s.version;
  $("update").hidden = !s.update; $("update").disabled = s.games.some(x => x.busy);
}
$("refresh").onclick = () => act("refresh");
$("update").onclick = () => act("restart");
launcher.watch(draw);
act("state");
