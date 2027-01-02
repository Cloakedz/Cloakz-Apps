// Blackwall: tabs, address bar, start page, bookmarks, history, downloads. Kept in this window's storage on this PC.
(() => {
  const $ = id => document.getElementById(id);
  const B = window.sb || new Proxy({}, { get: () => () => Promise.resolve(null) });
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  // notices type themselves out with a cursor (Netrunner touches); read straight from storage as this runs before the rest is set up
  const toast = t => {
    const el = $("toast"); clearInterval(toast.ti); clearTimeout(toast.t);
    if (store.get("fx2", true) && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const s = mk("span"), c = mk("i", "cur"); el.replaceChildren(s, c); el.setAttribute("aria-label", t);
      let i = 0; toast.ti = setInterval(() => { s.textContent = t.slice(0, ++i); if (i >= t.length) clearInterval(toast.ti); }, 18);
    } else { el.removeAttribute("aria-label"); el.textContent = t; }
    el.classList.add("on");
    toast.t = setTimeout(() => el.classList.remove("on"), Math.max(2000, t.length * 55));
  };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  const favi = u => {
    const h = host(u);
    // Use the site's own icon even when Google's bookmark cache is stale.
    if (h === "cloakz.dev") return "https://cloakz.dev/red-mage.png";
    return h ? "https://www.google.com/s2/favicons?sz=64&domain=" + h : "";
  };
  const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const ICON_SND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>';
  const ICON_MUTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>';
  const ICON_SPLIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14"/></svg>';
  const RELOAD = "M20 12a8 8 0 1 1-2.3-5.7L20 8.5M20 3.5v5h-5", STOP = "M6 6l12 12M18 6 6 18";

  // set in a window made by dragging a tab out of another one: it opens just that page, and its tabs aren't remembered
  const SOLO = new URLSearchParams(location.search).get("open") || "";
  let cfg = { adBlock: true, popBlock: true, search: "google" };
  B.cfg().then(c => { if (c) { cfg = c; paintSettings(); } }).catch(() => {});
  const ENG = { google: "https://www.google.com/search?q=", ddg: "https://duckduckgo.com/?q=", bing: "https://www.bing.com/search?q=", brave: "https://search.brave.com/search?q=" };
  function toUrl(q) {
    q = String(q || "").trim(); if (!q) return "";
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q) || /^about:/i.test(q)) return q;
    if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(q) || (/^[^\s]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(q) && !/\s/.test(q))) return "https://" + q;
    return (ENG[cfg.search] || ENG.google) + encodeURIComponent(q);
  }

  /* ---------- tabs ---------- */
  let tabs = [], cur = null, seq = 0;
  const closed = [];
  // netrunner touches (derez, data shard, copy flash); declared up here because restoring tabs at start-up can close tabs
  let fxOn = store.get("fx2", true);
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fxNow = () => fxOn && !still();
  // tabs restored at start-up don't materialize one by one (the start-up breach covers that)
  let fxReady = false; setTimeout(() => { fxReady = true; }, 2500);
  const BRK = "<b></b><b></b><b></b><b></b>";
  // a short-lived effect laid over an element (fixed, so redrawing the tab row can't cut it short)
  function fxOver(el, cls, ms, html) {
    const r = el && el.getBoundingClientRect(); if (!r || !r.width) return null;
    const o = mk("div", cls); o.setAttribute("aria-hidden", "true"); if (html) o.innerHTML = html;
    Object.assign(o.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    document.body.append(o); setTimeout(() => o.remove(), ms); return o;
  }
  const tabEl = id => document.querySelector('#tabs .tab[data-id="' + id + '"]');

  const now = () => tabs.find(t => t.id === cur);
  // Home isn't a tab: it's what you see with no tab picked (the logo, top-left). Searching from Home opens a tab.
  // Setting: pause videos in a tab when you leave it, and carry on when you come back
  let autoPause = store.get("autoPause", true);
  const PAUSE_JS = `(() => { let n = 0; document.querySelectorAll("video, audio").forEach(v => { if (!v.paused && !v.ended) { v.pause(); v.dataset.sbPaused = "1"; n++; } }); return n; })()`;
  const RESUME_JS = `(() => { document.querySelectorAll("video[data-sb-paused], audio[data-sb-paused]").forEach(v => { delete v.dataset.sbPaused; v.play().catch(() => {}); }); })()`;
  // run a script in a tab: its own page first, then the frames inside it (a video player from another site, like Crunchyroll's)
  const tabEmpty = r => r == null || r === false || r === 0 || r === "none" || (typeof r === "object" && r.has === false);
  async function tabRun(t, js, gesture) {
    if (!t || !t.wv) return null;
    let r = null; try { r = await t.wv.executeJavaScript(js, !!gesture); } catch {}
    if (!tabEmpty(r) || !t.wcId) return r;
    let f = null; try { f = await B.frameRun(t.wcId, js, !!gesture); } catch {}
    return f == null ? r : f;
  }
  function leaveTab(id) { if (!autoPause || id == null) return; const t = tabs.find(x => x.id === id); if (t && t.wv) tabRun(t, PAUSE_JS).then(n => { if (n) { t.bgPaused = true; setTimeout(miniTick, 200); } }).catch(() => {}); }
  function enterTab(t) { if (!autoPause || !t || !t.wv) return; tabRun(t, RESUME_JS, true).catch(() => {}); }
  function goHome() {
    { const old = now(); if (old) old.seen = Date.now(); }
    leaveTab(cur);
    cur = null;
    tabs.forEach(x => { if (x.wv) x.wv.classList.add("off"); });
    $("start").hidden = false; startRender();
    layoutSplit(); tear($("start"));
    renderTabs(); paintBar(); save(); setTimeout(miniTick, 50);
    setTimeout(() => { $("url").focus(); }, 30);   // Home: type in the bar at the top
  }
  function newTab(url, bg) {
    if (!url) { goHome(); return null; }
    // holdPlay: opened in the background (middle-click): its video stays silent and paused until you first open the tab
    const t = { id: ++seq, url: url || "", title: "", icon: "", loading: false, audible: false, wv: null, blocked: 0, wcId: 0, zoom: 1, holdPlay: !!bg, matAt: fxReady && fxNow() ? Date.now() : 0 };
    tabs.push(t);
    if (t.url) makeView(t);
    if (bg) renderTabs(); else select(t.id);
    save();
    return t;
  }
  function makeView(t) {
    const wv = document.createElement("webview");
    wv.setAttribute("partition", "persist:web");
    wv.setAttribute("allowpopups", "");
    wv.setAttribute("webpreferences", "contextIsolation=yes, backgroundThrottling=yes");
    wv.src = t.url;
    wv.classList.add("off");
    t.wv = wv;
    wv.addEventListener("dom-ready", () => { try { t.wcId = wv.getWebContentsId(); if (t.lock) B.lock(t.wcId, t.lock); } catch {} try { if (t.id === cur && window.bwx) window.bwx.active(t.wcId); } catch {} try { wv.setZoomFactor(t.zoom); } catch {} try { wv.setAudioMuted(!!t.muted || (t.holdPlay && t.id !== cur)); } catch {} }, { once: false });
    wv.addEventListener("focus", () => { if (split && cur !== t.id && inSplit(t.id) && splitShown()) select(t.id); });
    wv.addEventListener("did-start-loading", () => { t.loading = true; paint(t); });
    wv.addEventListener("did-stop-loading", () => { t.loading = false; paint(t); });
    wv.addEventListener("did-navigate", () => { t.tr = false; t.lang = ""; });   // a new page: shown as it is until translated again
    wv.addEventListener("did-stop-loading", () => trAfterLoad(t));
    if (t.y) { const y = t.y, u = t.url; t.y = 0; wv.addEventListener("did-stop-loading", () => { if (t.url === u) wv.executeJavaScript("if (!scrollY) scrollTo(0, " + y + ")").catch(() => {}); }, { once: true }); }   // waking from sleep: back to where you had scrolled
    const navUpd = () => { try { t.back = wv.canGoBack(); t.fwd = wv.canGoForward(); } catch {} };
    wv.addEventListener("did-navigate", navUpd);
    wv.addEventListener("did-navigate-in-page", e => { if (e.isMainFrame) navUpd(); });
    // back / forward: the page comes in from the side you're going
    const bfIn = () => { const d = t.bfDir; t.bfDir = 0; if (!d || t.id !== cur || !fxNow()) return; wv.classList.remove("bfL", "bfR"); void wv.offsetWidth; wv.classList.add(d < 0 ? "bfR" : "bfL"); setTimeout(() => wv.classList.remove("bfL", "bfR"), 360); };
    wv.addEventListener("did-navigate", bfIn);
    wv.addEventListener("did-navigate-in-page", e => { if (e.isMainFrame) bfIn(); });
    wv.addEventListener("did-navigate", e => { { const v = u => { try { return new URL(u).searchParams.get("v") || u; } catch { return u; } }; if (v(e.url) !== v(t.url)) t.ytAt = 0; } t.url = e.url; t.blocked = 0; t.trackers = 0; t.hosts = {}; addHistory(t); paint(t); save(); });
    wv.addEventListener("did-navigate-in-page", e => { if (e.isMainFrame) { const v = u => { try { return new URL(u).searchParams.get("v") || u; } catch { return u; } }; if (v(e.url) !== v(t.url)) t.ytAt = 0; t.url = e.url; paint(t); save(); } });
    wv.addEventListener("page-title-updated", e => { t.title = e.title; paint(t); updHistoryTitle(t); if (t.decPending) { t.decPending = false; decrypt(t); } });
    // each new page fades in as it opens
    wv.addEventListener("did-navigate", () => { wv.classList.remove("bw-fade"); void wv.offsetWidth; wv.classList.add("bw-fade"); });
    wv.addEventListener("page-favicon-updated", e => { t.icon = (e.favicons || [])[0] || ""; paint(t); });
    wv.addEventListener("media-started-playing", () => {
      // a background tab you haven't opened yet: its autoplaying video is paused, to carry on when you open the tab
      if (t.holdPlay && t.id !== cur) { try { wv.executeJavaScript(PAUSE_JS).catch(() => {}); } catch {} return; }
      t.audible = true; paint(t);
    });
    wv.addEventListener("media-paused", () => { t.audible = false; paint(t); });
    wv.addEventListener("enter-html-full-screen", () => { document.body.classList.add("full"); B.full(true); });
    wv.addEventListener("leave-html-full-screen", () => { document.body.classList.remove("full"); B.full(false); });
    wv.addEventListener("found-in-page", e => { const r = e.result; if (r && r.finalUpdate) $("findN").textContent = r.matches ? r.activeMatchOrdinal + "/" + r.matches : "0/0"; });
    wv.addEventListener("did-fail-load", e => { if (e.isMainFrame && e.errorCode !== -3) { t.loading = false; paint(t); } });
    // the page crashed: reload it once by itself instead of leaving a blank tab (a second crash within a minute waits for you)
    wv.addEventListener("render-process-gone", e => {
      if (e.details && e.details.reason === "clean-exit") return;
      t.loading = false; t.audible = false; t.frozen = false; paint(t);
      const again = t.crashAt && Date.now() - t.crashAt < 60e3; t.crashAt = Date.now();
      if (again) { toast((t.title || host(t.url) || "This tab") + " crashed again. Press reload to try once more"); return; }
      toast((t.title || host(t.url) || "A tab") + " crashed. Reloading it");
      setTimeout(() => { try { wv.reload(); } catch {} }, 600);
    });
    wv.addEventListener("did-start-navigation", e => { if (e.isMainFrame && !e.isInPlace) { t.loadPct = 15; t.decPending = true; prog(); } });
    $("view").append(wv);
  }
  function select(id) {
    const t = tabs.find(x => x.id === id); if (!t) return;
    // Dec 12 2026: leaving a tab that's playing full screen (or opening a link from it) ends full screen first,
    // so the new page doesn't open stuck in full screen
    if (cur !== id && document.body.classList.contains("full")) {
      const o = now(); if (o && o.wv) { try { o.wv.executeJavaScript("document.fullscreenElement && document.exitFullscreen()").catch(() => {}); } catch {} }
      document.body.classList.remove("full"); try { B.full(false); } catch {}
    }
    const paneSwap = split && inSplit(id) && inSplit(cur);   // clicking between the two halves of split view
    if (cur !== id) { const old = now(); if (old) old.seen = Date.now(); if (!paneSwap) { leaveTab(cur); thaw(t).then(() => setTimeout(() => enterTab(t), 60)); } else thaw(t); }
    const changed = cur !== id;
    cur = id; t.seen = Date.now(); t.asleep = false; t.bgPaused = false; t.miniX = false; t.typed = false;
    try { if (t.wcId && window.bwx) window.bwx.active(t.wcId); } catch {}
    if (t.holdPlay) {   // first time you open a middle-clicked tab: sound on, and its video starts
      t.holdPlay = false;
      if (t.wv) { try { t.wv.setAudioMuted(!!t.muted); } catch {} try { t.wv.executeJavaScript(RESUME_JS, true).catch(() => {}); } catch {} }
    }
    tabs.forEach(x => { if (x.wv) x.wv.classList.toggle("off", x.id !== id); });
    if (t.url && !t.wv) { const r = resumeUrl(t); if (r !== t.url) t.url = r; makeView(t); }
    if (t.wv) t.wv.classList.remove("off");
    $("start").hidden = !!t.url;
    if (!t.url) startRender();
    layoutSplit();
    if (changed && !paneSwap) tear(t.wv || $("start"));
    renderTabs(); paintBar(); save(); setTimeout(miniTick, 50);
    try { clearTimeout(select.pt); select.pt = setTimeout(pingTick, 400); } catch {}
    if (!t.url) setTimeout(() => $("url").focus(), 30);
  }
  // quiet: the tab moved to another window, so no derez
  function close(id, quiet) {
    const i = tabs.findIndex(t => t.id === id); if (i < 0) return;
    if (tabs[i].lock && !quiet) { toast("This tab is locked. Right-click it to unlock it first"); return; }
    if (!quiet) derez(id);
    const [t] = tabs.splice(i, 1);
    if (t.url) { closed.push(t.url); if (closed.length > 25) closed.shift(); }
    if (t.wv) t.wv.remove();
    if (split && inSplit(id)) { split = null; layoutSplit(); }
    groupTidy();
    if (!tabs.length) { goHome(); return; }
    if (cur === id) select(tabs[Math.min(i, tabs.length - 1)].id); else { renderTabs(); save(); }
  }
  /* ---------- decrypt: a new page's title arrives as scrambled code that settles into the real name ---------- */
  const GLYPHS = "ABCDEF0123456789#$%&*<>/\\=+";
  const decs = new Map();   // tab id -> start time
  function decrypt(t) {
    if (!fxNow() || !t.title) return;
    const go = !decs.size; decs.set(t.id, performance.now());
    if (!go) return;
    const step = now => {
      for (const [id, t0] of decs) {
        const tab = tabs.find(x => x.id === id), el = document.querySelector('#tabs .tab[data-id="' + id + '"] .t');
        const p = Math.min((now - t0) / 700, 1);
        if (!tab || !el) { decs.delete(id); continue; }
        const real = tab.title, keep = Math.floor(real.length * p);
        if (p >= 1) { el.textContent = real; el.classList.remove("dec"); decs.delete(id); continue; }
        el.classList.add("dec");
        el.textContent = real.slice(0, keep) + [...real.slice(keep)].map(c => c === " " ? " " : GLYPHS[Math.random() * GLYPHS.length | 0]).join("");
      }
      if (decs.size) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /* ---------- derez: a closed tab breaks into red slices that slide off ---------- */
  function derez(id) {
    if (!fxOn || still()) return;
    const el = document.querySelector('#tabs .tab[data-id="' + id + '"]'); if (!el) return;
    const r = el.getBoundingClientRect(); if (!r.width) return;
    const box = mk("div", "derez"); box.setAttribute("aria-hidden", "true");
    Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    for (let k = 0, n = 5; k < n; k++) {
      const s = el.cloneNode(true); s.classList.remove("dragging", "drop-l", "drop-r", "back"); s.removeAttribute("draggable"); s.removeAttribute("data-id");
      s.style.clipPath = "inset(" + (k * 100 / n) + "% 0 " + (100 - (k + 1) * 100 / n) + "% 0)";
      s.style.setProperty("--dx", ((k % 2 ? -1 : 1) * (40 + Math.random() * 120)).toFixed(0) + "px");
      s.style.animationDelay = (Math.random() * 3 | 0) * 30 + "ms";
      s.append(mk("i", "dzr")); box.append(s);
    }
    document.body.append(box); setTimeout(() => box.remove(), 480);
  }
  function go(q) {
    const url = toUrl(q); if (!url) return;
    let t = now();
    if (!t) { t = newTab(url); try { t.wv.focus(); } catch {} return; }   // from Home: a new tab
    if (t.lock && !lockHome(t, url)) { t = newTab(url); try { t.wv.focus(); } catch {} return; }   // a locked tab stays where it is
    t.url = url; t.title = ""; t.icon = "";
    if (t.wv) t.wv.loadURL(url).catch(() => {}); else makeView(t);
    select(t.id);
    try { t.wv.focus(); } catch {}
  }
  // pages fire loading/title/icon events in bursts: redraw the tab row at most once per frame, not once per event
  let paintQ = 0, paintCur = false;
  function paint(t) {
    if (t.id === cur) paintCur = true;
    if (paintQ) return;
    paintQ = requestAnimationFrame(() => { paintQ = 0; renderTabs(); if (paintCur) { paintCur = false; paintBar(); } });
  }
  let tabDrag = null;
  /* ---------- tab groups (like Chrome): a named, coloured chip; click it to fold its tabs away ---------- */
  const GCOL = { grey: "#8b8f9c", blue: "#5b8def", red: "#e3192f", yellow: "#f2b33d", green: "#3ccf8e", pink: "#ff5fa2", purple: "#a77bff", cyan: "#3cc8e0", orange: "#ff8a3d" };
  let groups = SOLO ? [] : store.get("groups", []); if (!Array.isArray(groups)) groups = [];
  const grp = id => groups.find(g => g.id === id);
  function groupTidy() {   // keep each group's tabs side by side, and forget empty groups
    const order = []; const seen = new Set();
    tabs.forEach(t => { if (!t.g || !grp(t.g)) { t.g = 0; order.push(t); return; } if (seen.has(t.g)) return; seen.add(t.g); tabs.filter(x => x.g === t.g).forEach(x => order.push(x)); });
    tabs.splice(0, tabs.length, ...order);
    groups = groups.filter(g => tabs.some(t => t.g === g.id));
  }
  async function groupNew(t) {
    const used = new Set(groups.map(g => g.color)), color = Object.keys(GCOL).find(c => !used.has(c)) || "grey";
    const g = { id: Date.now(), name: "", color, collapsed: false };
    groups.push(g); groupAdd(t, g);
    const n = await window.__askAsync("Name this group (or leave it blank)", "");
    if (n != null) { g.name = n.trim().slice(0, 30); renderTabs(); save(); }
  }
  function groupAdd(t, g) {
    t.g = g.id; const last = [...tabs].reverse().find(x => x.g === g.id && x !== t);
    if (last) { tabs.splice(tabs.indexOf(t), 1); tabs.splice(tabs.indexOf(last) + 1, 0, t); }
    g.collapsed = false; groupTidy(); renderTabs(); save();
  }
  function groupMenu(e, g) {
    e.preventDefault(); e.stopPropagation();
    const rows = [
      { label: "Rename group", act: async () => { const n = await window.__askAsync("Group name", g.name); if (n != null) { g.name = n.trim().slice(0, 30); renderTabs(); save(); } } },
      { label: "Colour", sub: () => Object.entries(GCOL).map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1) + (g.color === k ? "  ✓" : ""), dot: v, act: () => { g.color = k; renderTabs(); save(); } })) },
      { label: g.collapsed ? "Expand group" : "Collapse group", act: () => { g.collapsed = !g.collapsed; if (g.collapsed && now() && now().g === g.id) { const o = tabs.find(x => x.g !== g.id); if (o) select(o.id); else goHome(); } renderTabs(); save(); } },
      "-",
      { label: "Ungroup", act: () => { tabs.forEach(t => { if (t.g === g.id) t.g = 0; }); groupTidy(); renderTabs(); save(); } },
      { label: "Close group", act: () => { tabs.filter(t => t.g === g.id).forEach(t => close(t.id)); } }
    ];
    menuAt(e.clientX, e.clientY, 0, rows);
  }
  function tabMenu(e, t) {
    e.preventDefault(); e.stopPropagation();
    const others = groups.filter(g => g.id !== t.g);
    const rows = [
      t.url && !t.lock ? { label: t.pin ? "Unpin tab" : "Pin tab", act: () => pinTab(t, !t.pin) } : null,
      /^https?:/i.test(t.url) ? { label: t.lock ? "Unlock from " + host(t.lock) : "Lock to " + host(t.url), act: () => lockTab(t, !t.lock) } : null,
      t.wv ? { label: "Picture in picture", act: () => pipTab(t) } : null,
      t.url ? "-" : null,
      t.pin ? null : { label: "Add tab to new group", act: () => groupNew(t) },
      others.length && !t.pin ? { label: "Add tab to group", sub: () => others.map(g => ({ label: g.name || "Unnamed group", dot: GCOL[g.color], act: () => groupAdd(t, g) })) } : null,
      t.g ? { label: "Remove from group", act: () => { const gid = t.g; t.g = 0; tabs.splice(tabs.indexOf(t), 1); const last = tabs.map(x => x.g).lastIndexOf(gid); tabs.splice(last + 1, 0, t); groupTidy(); renderTabs(); save(); } } : null,
      "-",
      inSplit(t.id) ? { label: "Exit split view", act: () => splitEnd() } : (cur != null && cur !== t.id && t.url && now() && now().url ? { label: "Split view with current tab", act: () => splitStart(cur, t.id) } : null),
      (t.audible || t.muted) || t.wv ? { label: t.muted ? "Unmute tab" : "Mute tab", act: () => muteTab(t) } : null,
      "-",
      { label: "Duplicate", act: () => { const d = newTab(t.url, true); if (d && t.g) { d.g = t.g; groupTidy(); renderTabs(); save(); } } },
      { label: "Close other tabs", act: () => tabs.filter(x => x !== t && !x.pin).forEach(x => close(x.id)) },   // pinned tabs stay
      t.lock ? null : { label: "Close tab", act: () => close(t.id) }
    ].filter(Boolean);
    menuAt(e.clientX, e.clientY, 0, rows);
  }
  /* ---------- pinned tabs: small icon-only tabs kept on the left; they survive "Close other tabs" and restarts ---------- */
  function pinTidy() {   // pinned tabs first, in their own order, then the rest
    const p = tabs.filter(t => t.pin), r = tabs.filter(t => !t.pin);
    tabs.splice(0, tabs.length, ...p, ...r);
  }
  function pinTab(t, on) {
    t.pin = !!on;
    if (t.pin) t.g = 0;   // pinned tabs aren't in groups
    pinTidy(); groupTidy(); pinTidy(); renderTabs(); save();
    if (t.pin && fxNow()) fxOver(tabEl(t.id), "brk4 pinlock", 420, BRK);
    toast(t.pin ? "Pinned. It stays on the left" : "Unpinned");
  }
  /* ---------- locked pins: a pinned tab that stays on its site. Bookmarks, searches and addresses typed while you're on it
     open in a new tab; the links on the site itself work (main.js handles clicks inside the page) ---------- */
  const lockHost = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  function lockHome(t, url) { const h = lockHost(url), s = lockHost(t.lock); return !!s && (h === s || h.endsWith("." + s)); }
  function lockTab(t, on) {
    t.lock = on ? t.url : "";
    if (t.wcId) B.lock(t.wcId, t.lock);
    if (on && !t.pin) pinTab(t, true); else { renderTabs(); save(); }
    if (on && fxNow()) fxOver(tabEl(t.id), "brk4 pinlock", 420, BRK);
    toast(on ? "Locked to " + host(t.lock) + ". Anything else opens in a new tab" : "Unlocked. It's a normal pinned tab again");
  }
  /* ---------- picture in picture: the video in a tab pops out into a small floating window ---------- */
  const PIP_JS = `(async () => {
    if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return "off"; }
    const vs = [...document.querySelectorAll("video")].filter(v => v.readyState > 0);
    const v = vs.find(x => !x.paused && !x.ended) || vs.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
    if (!v) return "none";
    v.disablePictureInPicture = false;   // some sites switch picture in picture off; Blackwall lets you pop them out anyway
    await v.requestPictureInPicture(); return "on";
  })()`;
  async function pipTab(t) {
    if (!t || !t.wv) return;
    if (t.frozen) await thaw(t);
    try {
      const r = await tabRun(t, PIP_JS, true);   // true: counts as a click, which the browser requires for picture in picture
      if (r === "none") toast("No video on this page to pop out");
      else if (r === "off") toast("Picture in picture closed");
    } catch { toast("This video can't be popped out"); }
  }
  // blood-red sites (Twitch, Crunchyroll, Amazon, Prime Video): their tab icon is recoloured red too
  const redIcon = u => { try { const h = new URL(u).hostname.toLowerCase(); const mine = cfg.redSites || {}; for (let d = h; d && d.includes("."); d = d.slice(d.indexOf(".") + 1)) if (Object.prototype.hasOwnProperty.call(mine, d)) return !!mine[d]; return h !== "aws.amazon.com" && (/(^|\.)(twitch\.tv|crunchyroll\.com|primevideo\.com)$/.test(h) || /(^|\.)amazon\.(?:[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h)); } catch { return false; } };
  function renderTabs() {
    const box = $("tabs"); box.replaceChildren();
    let lastG = 0;
    tabs.forEach(t => {
      const g = t.g ? grp(t.g) : null;
      if (g && g.id !== lastG) {
        const c = mk("div", "tgrp" + (g.collapsed ? " shut" : "")); c.style.setProperty("--gc", GCOL[g.color] || GCOL.grey);
        c.title = (g.name || "Group") + " · " + tabs.filter(x => x.g === g.id).length + " tabs · click to " + (g.collapsed ? "open" : "fold");
        c.append(mk("span", "", g.name || (g.collapsed ? String(tabs.filter(x => x.g === g.id).length) : "")));
        c.onclick = () => { g.collapsed = !g.collapsed; if (g.collapsed && now() && now().g === g.id) { const o = tabs.find(x => x.g !== g.id); if (o) select(o.id); else goHome(); } renderTabs(); save(); };
        c.oncontextmenu = e => groupMenu(e, g);
        c.addEventListener("dragover", e => { if (tabDrag) { e.preventDefault(); c.classList.add("drop"); } });
        c.addEventListener("dragleave", () => c.classList.remove("drop"));
        c.addEventListener("drop", e => { e.preventDefault(); c.classList.remove("drop"); if (tabDrag && !tabDrag.lock) { const m = tabDrag; tabDrag = null; m.g = g.id; tabs.splice(tabs.indexOf(m), 1); tabs.splice(tabs.findIndex(x => x.g === g.id), 0, m); g.collapsed = false; groupTidy(); renderTabs(); save(); } });
        box.append(c);
      }
      lastG = g ? g.id : 0;
      if (g && g.collapsed) return;
      const b = mk("div", "tab" + (t.id === cur ? " on" : "") + (g ? " ing" : "") + (t.asleep ? " asleep" : "") + (t.pin ? " pin" : "") + (t.lock ? " lock" : "")); b.setAttribute("role", "tab"); b.title = (t.title || t.url || "New tab") + (t.asleep ? " (asleep to save memory; click to wake)" : t.frozen ? " (frozen to save CPU; click to wake)" : "");
      if (g) b.style.setProperty("--gc", GCOL[g.color] || GCOL.grey);
      if (t.matAt) { const age = Date.now() - t.matAt; if (age < 500) { b.classList.add("mat"); b.style.setProperty("--md", -age + "ms"); } else t.matAt = 0; }
      if (inSplit(t.id)) { b.classList.add("sp"); if (splitShown()) b.classList.add("spon"); }
      b.oncontextmenu = e => tabMenu(e, t);
      if (t.loading) b.append(mk("i", "spin"));
      else if (t.icon || t.url) { const im = mk("img"); im.alt = ""; im.src = t.icon || favi(t.url); if (redIcon(t.url)) im.classList.add("redic"); im.onerror = () => { im.replaceWith(mk("span", "fi", (host(t.url) || "?")[0].toUpperCase())); }; b.append(im); }
      else { const im = mk("img"); im.alt = ""; im.src = "assets/blackwall.png"; b.append(im); }
      b.append(mk("span", "t", t.title || (t.url ? host(t.url) : "New tab")));
      if (inSplit(t.id)) { const s = mk("span", "spi"); s.innerHTML = ICON_SPLIT; s.title = "In split view"; b.append(s); }
      if (t.audible || t.muted) { const s = mk("button", "snd" + (t.muted ? " muted" : "")); s.type = "button"; s.title = t.muted ? "Unmute tab" : "Mute tab"; s.setAttribute("aria-label", s.title); s.innerHTML = t.muted ? ICON_MUTE : ICON_SND; s.onclick = e => { e.stopPropagation(); muteTab(t); }; s.onmousedown = e => e.stopPropagation(); b.append(s); }
      if (!t.pin) {
        const x = mk("button", "x"); x.type = "button"; x.setAttribute("aria-label", "Close tab"); x.innerHTML = ICON_X;
        x.onclick = e => { e.stopPropagation(); close(t.id); };
        b.append(x);
      } else b.setAttribute("aria-label", (t.lock ? "Locked: " : "Pinned: ") + (t.title || host(t.url)));
      b.onmousedown = e => { if (e.button === 1 && !t.pin) { e.preventDefault(); close(t.id); } };
      // clicking a locked tab you're already on brings it back to its own site
      b.onclick = () => { if (t.lock && t.id === cur && t.wv && !lockHome(t, t.url)) t.wv.loadURL(t.lock).catch(() => {}); else select(t.id); };
      // drag a tab left or right to reorder
      b.draggable = true;
      b.dataset.id = t.id;
      b.addEventListener("dragstart", e => {
        tabDrag = t; e.dataTransfer.effectAllowed = "move";
        t.dragTok = Math.random().toString(36).slice(2);
        try { e.dataTransfer.setData("text/plain", t.url || ""); if (/^https?:/i.test(t.url) && !t.lock) e.dataTransfer.setData(TAB_MIME, JSON.stringify({ tok: t.dragTok, url: resumeUrl(t), title: t.title || "" })); } catch {}
        requestAnimationFrame(() => b.classList.add("dragging"));
      });
      // a fading red afterimage follows the dragged tab along the row
      b.addEventListener("drag", e => {
        if (!fxNow() || !e.clientX) return;
        const n = performance.now(); if (n - (b.aftAt || 0) < 30) return; b.aftAt = n;
        const r = b.getBoundingClientRect(), a = mk("div", "aftimg"); a.setAttribute("aria-hidden", "true");
        Object.assign(a.style, { left: (e.clientX - r.width / 2) + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
        document.body.append(a); setTimeout(() => a.remove(), 360);
      });
      b.addEventListener("dragend", e => {
        tabDrag = null; document.querySelectorAll(".tab.dragging, .tab.drop-l, .tab.drop-r").forEach(el => el.classList.remove("dragging", "drop-l", "drop-r"));
        // dropped outside this window: the tab moves to a new window there, unless another Blackwall window took it
        const x = e.screenX, y = e.screenY, tok = t.dragTok;
        const out = x < window.screenX || y < window.screenY || x > window.screenX + window.outerWidth || y > window.screenY + window.outerHeight;
        if (e.dataTransfer.dropEffect === "none" && (x || y) && out && !t.lock && /^https?:/i.test(t.url))
          setTimeout(() => { if (!claimed.has(tok) && tabs.includes(t)) tearOff(t, x, y); }, 300);
      });
      b.addEventListener("dragover", e => {
        if (!tabDrag || tabDrag === t) return; e.preventDefault();
        const r = b.getBoundingClientRect(), right = e.clientX > r.left + r.width / 2;
        b.classList.toggle("drop-r", right); b.classList.toggle("drop-l", !right);
      });
      b.addEventListener("dragleave", () => b.classList.remove("drop-l", "drop-r"));
      b.addEventListener("drop", e => {
        e.preventDefault(); if (!tabDrag || tabDrag === t) return;
        const right = b.classList.contains("drop-r"), moving = tabDrag;
        tabs.splice(tabs.indexOf(moving), 1);
        tabs.splice(tabs.indexOf(t) + (right ? 1 : 0), 0, moving);
        moving.pin = !!t.pin || !!moving.lock;   // dropped among pinned tabs it's pinned; among the rest it isn't
        moving.g = moving.pin ? 0 : (t.g || 0);   // dropped among a group's tabs: it joins that group
        tabDrag = null; pinTidy(); groupTidy(); pinTidy(); renderTabs(); save();
      });
      box.append(b);
    });
    document.title = (now() && now().title ? now().title + " · " : "") + "Blackwall";
    $("homeBtn").classList.toggle("on", cur === null);
  }
  /* ---------- moving a tab between Blackwall windows: drop it on another window's tab row ---------- */
  const TAB_MIME = "application/x-blackwall-tab", claimed = new Set();
  const extDrag = e => !tabDrag && e.dataTransfer && [...e.dataTransfer.types].includes(TAB_MIME);
  const topRow = document.querySelector(".top");
  topRow.addEventListener("dragover", e => { if (!extDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; topRow.classList.add("tabdrop"); });
  topRow.addEventListener("dragleave", e => { if (!topRow.contains(e.relatedTarget)) topRow.classList.remove("tabdrop"); });
  topRow.addEventListener("drop", e => {
    topRow.classList.remove("tabdrop");
    if (!extDrag(e)) return;
    e.preventDefault(); e.stopPropagation();
    let d = null; try { d = JSON.parse(e.dataTransfer.getData(TAB_MIME)); } catch {}
    if (!d || typeof d.tok !== "string" || !/^https?:\/\//i.test(d.url || "")) return;
    // goes where it was dropped: before the first tab whose middle is right of the pointer
    const el = [...document.querySelectorAll("#tabs .tab")].find(x => { const r = x.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    const before = el ? tabs.find(x => x.id === +el.dataset.id) : null;
    const nt = newTab(d.url); if (!nt) return;
    nt.title = String(d.title || "").slice(0, 300);
    if (before) { tabs.splice(tabs.indexOf(nt), 1); tabs.splice(tabs.indexOf(before), 0, nt); nt.g = before.g || 0; groupTidy(); }
    renderTabs(); save();
    B.claimTab(d.tok);   // the window it came from closes its copy
  });
  B.onTabClaimed(tok => {
    const t = tabs.find(x => x.dragTok === tok); if (!t) return;
    claimed.add(tok); close(t.id, true);
    if (SOLO && !tabs.length) B.close();
  });
  function tearOff(t, x, y) {
    B.newWindow(resumeUrl(t), x, y);
    close(t.id, true);
    if (SOLO && !tabs.length) B.close();   // a dragged-out window with nothing left in it goes away
  }
  function paintBar() {
    const t = now() || { url: "", loading: false, blocked: 0, zoom: 1, wv: null };   // Home
    const wv = t.wv;
    // cached from navigation events: asking the webview directly is a blocking call to the main process
    $("bBack").disabled = !(wv && t.back); $("bFwd").disabled = !(wv && t.fwd);
    $("bReloadI").setAttribute("d", t.loading ? STOP : RELOAD);
    $("urlForm").classList.toggle("loading", !!t.loading);
    if (document.activeElement !== $("url")) $("url").value = t.url || "";
    const secure = /^https:/.test(t.url);
    $("urlIc").classList.toggle("lock", secure);
    const ic = t.url ? (secure ? "s" : "u") : "h";
    if ($("urlIc").dataset.k !== ic) $("urlIc").dataset.k = ic, $("urlIc").innerHTML = t.url ? (secure ? '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>' : '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>') : '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>';
    $("urlIc").setAttribute("title", t.url ? (secure ? "Connection is secure" : "This page isn't using a secure connection") : "");
    const bm = !!bmFindUrl(t.url);
    $("bStar").classList.toggle("on", bm); $("bStarI").setAttribute("fill", bm ? "currentColor" : "none");
    $("bStar").disabled = !t.url;
    { const b = $("bTr"); b.disabled = !wv || !t.url; b.classList.toggle("on", !!t.tr); b.classList.toggle("busy", !!t.trBusy); b.setAttribute("aria-pressed", t.tr ? "true" : "false");
      b.classList.toggle("foreign", !t.tr && !!t.lang && !/^en\b/i.test(t.lang));
      b.title = t.tr ? "Translated to English. Click to show the original" : (t.lang && !/^en\b/i.test(t.lang) ? "This page looks like it isn't in English. Click to translate it" : "Translate to English"); }
    $("shieldN").textContent = cfg.adBlock && t.blocked ? (t.blocked > 99 ? "99+" : String(t.blocked)) : "";
    $("bShield").classList.toggle("on", cfg.adBlock);
    $("zoomT").textContent = Math.round((t.zoom || 1) * 100) + "%";
    prog();
  }
  function prog() {
    const t = now(), on = !!(t && t.loading);
    $("scan").classList.toggle("on", on);
    $("prog").classList.toggle("on", on);
    $("progI").style.width = on ? "70%" : "100%";
    if (!on) setTimeout(() => { if (!(now() && now().loading)) $("progI").style.width = "0"; }, 400);
  }
  // YouTube: remember how far into the video you were, so it picks up there after a restart (or when a sleeping tab wakes)
  const isYtWatch = u => /^https:\/\/(www\.|m\.)?youtube\.com\/(watch|shorts\/|live\/)/i.test(u || "") || /^https:\/\/youtu\.be\//i.test(u || "");
  function resumeUrl(t) {
    if (!t.ytAt || !isYtWatch(t.url) || t.ytAt < 5) return t.url;
    try { const u = new URL(t.url); u.searchParams.set("t", Math.floor(t.ytAt) + "s"); return u.href; } catch { return t.url; }
  }
  async function ytRemember() {
    let changed = false;
    for (const t of tabs) {
      if (!t.wv || t.frozen || !isYtWatch(t.url)) continue;   // a frozen page can't answer (and its video isn't moving)
      try {
        const at = await t.wv.executeJavaScript(`(() => { const v = document.querySelector("video"); return v && isFinite(v.currentTime) ? (v.duration && v.currentTime > v.duration - 8 ? 0 : v.currentTime) : -1; })()`);
        if (at >= 0 && Math.abs((t.ytAt || 0) - at) >= 2) { t.ytAt = at; changed = true; }
      } catch {}
    }
    if (changed) save();
  }
  setInterval(ytRemember, 5000);
  window.addEventListener("beforeunload", () => save());
  function save() { if (SOLO) return; store.set("groups", groups); store.set("tabs", { list: tabs.filter(t => t.url).map(t => ({ url: resumeUrl(t), title: t.title, g: t.g || 0, pin: !!t.pin, lock: t.lock || "" })), cur: cur === null ? -1 : Math.max(0, tabs.filter(t => t.url).findIndex(t => t.id === cur)) }); }

  /* ---------- bookmarks, shortcuts, history ---------- */
  const QUICK_DEF = [["YouTube", "https://www.youtube.com/"], ["Google", "https://www.google.com/"], ["Reddit", "https://www.reddit.com/"], ["Twitch", "https://www.twitch.tv/"],
    ["Nexus Mods", "https://www.nexusmods.com/"], ["Modrinth", "https://modrinth.com/"], ["Gmail", "https://mail.google.com/"]].map(([n, u]) => ({ n, u }));
  let quick = store.get("quick", null); if (!Array.isArray(quick)) quick = QUICK_DEF.slice();
  let bms = store.get("bookmarks", []); if (!Array.isArray(bms)) bms = [];
  (function fix(list) { list.forEach(n => { if (n.f && !Array.isArray(n.items)) n.items = []; if (n.f) fix(n.items); }); })(bms);
  let hist = store.get("history", []); if (!Array.isArray(hist)) hist = [];
  let bmBar = store.get("bmBar", true);
  function addHistory(t) {
    if (!/^https?:/.test(t.url)) return;
    hist = hist.filter(h => h.u !== t.url); hist.unshift({ u: t.url, t: t.title || host(t.url), at: Date.now() });
    if (hist.length > 1500) hist.length = 1500; store.set("history", hist);
  }
  function updHistoryTitle(t) { const h = hist.find(x => x.u === t.url); if (h && t.title) { h.t = t.title; store.set("history", hist); } }
  /* bookmarks: links and folders, and folders can hold more folders. Saved as a tree: { u, t } for a link, { f: true, t, items } for a folder */
  const FOLDER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const CHEV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const bmSave = () => { store.set("bookmarks", bms); bmRender(); paintBar(); };
  function bmWalk(list, fn, parent) { for (const n of list) { if (fn(n, list, parent) === false) return false; if (n.f && bmWalk(n.items, fn, n) === false) return false; } }
  function bmFindUrl(url) { let hit = null; bmWalk(bms, (n, list) => { if (!n.f && n.u === url) { hit = { n, list }; return false; } }); return hit; }
  function bmListOf(node) { let hit = null; bmWalk(bms, (n, list) => { if (n === node) { hit = list; return false; } }); return hit; }
  function bmRemove(node) { const l = bmListOf(node); if (l) l.splice(l.indexOf(node), 1); }
  const bmInside = (folder, node) => { let yes = false; if (folder === node) return true; bmWalk(node.f ? node.items : [], n => { if (n === folder) { yes = true; return false; } }); return yes; };
  function bmFolders() { const out = [{ t: "Bookmarks bar", items: bms, depth: 0, root: true }]; const rec = (list, d) => list.forEach(n => { if (n.f) { out.push({ node: n, t: n.t, items: n.items, depth: d }); rec(n.items, d + 1); } }); rec(bms, 1); return out; }
  function bmMove(node, toList, before) {
    if (node.f && toList !== bms) { const owner = bmFolders().find(x => x.items === toList); if (owner && owner.node && bmInside(owner.node, node)) { toast("A folder can't go inside itself"); return; } }
    bmRemove(node);
    const i = before ? toList.indexOf(before) : -1;
    if (i >= 0) toList.splice(i, 0, node); else toList.push(node);
    bmSave();
  }
  function bmToggle() {
    const t = now(); if (!t || !t.url) return;
    const hit = bmFindUrl(t.url);
    if (hit) { hit.list.splice(hit.list.indexOf(hit.n), 1); toast("Bookmark removed"); }
    else {
      bms.push({ u: t.url, t: t.title || host(t.url) });
      if (!bmBar) { bmBar = true; store.set("bmBar", bmBar); }   // show the bar so the new bookmark can be dragged into a folder
      if (fxNow()) { const s = $("bStar"); fxOver(s, "brk4 lockon", 460, BRK); s.classList.remove("lockfx"); void s.offsetWidth; s.classList.add("lockfx"); setTimeout(() => s.classList.remove("lockfx"), 460); }
      toast("Bookmarked. Drag it onto a folder in the bookmarks bar to file it");
    }
    bmSave();
  }
  async function bmNewFolder(intoList) {
    const name = ((await window.__askAsync("Folder name", "New folder")) || "").trim().slice(0, 40); if (!name) return;
    (intoList || bms).push({ f: true, t: name, items: [] }); bmSave(); toast("Folder made. Drag bookmarks or folders onto it");
  }
  // one small menu at a time: right-click menus and folder drop-downs (with fly-outs for folders inside folders)
  let menus = [];
  function menuClose(fromLevel) { menus.filter(m => m.level >= (fromLevel || 0)).forEach(m => m.el.remove()); menus = menus.filter(m => m.level < (fromLevel || 0)); }
  document.addEventListener("mousedown", e => { if (!e.target.closest(".cm, .bm")) menuClose(0); });
  window.addEventListener("blur", () => menuClose(0));
  function menuAt(x, y, level, rows) {
    menuClose(level);
    const m = mk("div", "cm"); m.setAttribute("role", "menu");
    let addr = 0;
    rows.forEach(r => {
      if (r === "-") { m.append(mk("div", "cm-sep")); return; }
      const b = mk("button", "cm-r" + (r.dim ? " dim" : "")); b.type = "button";
      if (fxOn) { const a = mk("em", "cm-a", "0x" + (++addr).toString(16).toUpperCase().padStart(2, "0")); a.setAttribute("aria-hidden", "true"); b.append(a); }
      if (r.dot) { const d = mk("span", "cm-dot"); d.style.background = r.dot; b.append(d); }
      if (r.icon) { const ic = r.icon === "folder" ? mk("span", "cm-i") : mk("img", "cm-i"); if (r.icon === "folder") ic.innerHTML = FOLDER_SVG; else { ic.alt = ""; ic.src = r.icon; if (r.red) ic.classList.add("redic"); ic.onerror = () => ic.remove(); } b.append(ic); }
      b.append(mk("span", "cm-t", r.label));
      if (r.sub) { const c = mk("span", "cm-c"); c.innerHTML = CHEV; b.append(c); }
      if (r.sub) { const open = () => { const rc = b.getBoundingClientRect(); menuAt(rc.right - 4, rc.top - 6, level + 1, r.sub()); }; b.onmouseenter = open; b.onclick = e => { e.stopPropagation(); open(); }; }
      else {
        b.onmouseenter = () => menuClose(level + 1); b.onclick = e => { menuClose(0); r.act && r.act(e); };
        // middle-click a bookmark in a folder: it opens in a new tab and the menu stays open, so you can open several
        if (r.mid) { b.onmousedown = e => { if (e.button === 1) e.preventDefault(); }; b.onauxclick = e => { if (e.button === 1) { e.preventDefault(); r.mid(); } }; }
      }
      if (r.node) bmDragHooks(b, r.node, r.list);
      if (r.dropInto) bmDropInto(b, r.dropInto);
      m.append(b);
    });
    document.body.append(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(6, Math.min(x, innerWidth - w - 6)) + "px"; m.style.top = Math.max(6, Math.min(y, innerHeight - h - 6)) + "px";
    if (fxNow()) m.classList.add("cmscan");   // not "scan": that name is the loading line under the tabs, which is see-through
    menus.push({ el: m, level });
    return m;
  }
  // a folder's contents as menu rows (sub-folders open to the side)
  function bmRows(list) {
    const rows = list.map(n => n.f
      ? { label: n.t || "Folder", icon: "folder", sub: () => bmRows(n.items), node: n, list, dropInto: n.items }
      : { label: n.t || host(n.u), icon: favi(n.u), red: redIcon(n.u), act: e => (e.ctrlKey ? newTab(n.u, true) : go(n.u)), mid: () => { newTab(n.u, true); toast("Opened in a new tab"); }, node: n, list });
    if (!rows.length) rows.push({ label: "Empty. Drag bookmarks here", dim: true, act: () => {} });
    return rows;
  }
  function bmMoveRows(node) {
    return bmFolders().filter(f => !(node.f && f.node && bmInside(f.node, node))).map(f => ({ label: " ".repeat(f.depth * 3) + f.t, icon: "folder", act: () => { bmMove(node, f.items); toast("Moved to " + f.t); } }));
  }
  function bmContext(e, node, list) {
    e.preventDefault(); e.stopPropagation();
    const rows = node.f ? [
      { label: "Open all in new tabs", act: () => { let n = 0; bmWalk(node.items, x => { if (!x.f) { newTab(x.u, true); n++; } }); if (!n) toast("Nothing in this folder yet"); } },
      { label: "New folder inside", act: () => bmNewFolder(node.items) },
      "-",
      { label: "Rename", act: async () => { const v = ((await window.__askAsync("Folder name", node.t)) || "").trim().slice(0, 40); if (v) { node.t = v; bmSave(); } } },
      { label: "Move to", sub: () => bmMoveRows(node) },
      { label: "Delete folder", act: () => { let n = 0; bmWalk(node.items, x => { n++; }); bmRemove(node); bmSave(); toast(n ? "Folder and " + n + " item" + (n === 1 ? "" : "s") + " in it deleted" : "Folder deleted"); } }
    ] : [
      { label: "Open in new tab", act: () => newTab(node.u, true) },
      "-",
      { label: "Rename", act: async () => { const v = ((await window.__askAsync("Bookmark name", node.t)) || "").trim().slice(0, 80); if (v) { node.t = v; bmSave(); } } },
      { label: "Move to", sub: () => bmMoveRows(node) },
      { label: "New folder", act: () => bmNewFolder(list) },
      { label: "Delete", act: () => { bmRemove(node); bmSave(); toast("Bookmark removed"); } }
    ];
    menuAt(e.clientX, e.clientY, 0, rows);
  }
  // drag a bookmark or folder: drop it on a folder to put it inside, or on another bookmark to place it there
  let bmDrag = null;
  function bmDragHooks(el, node, list) {
    el.draggable = true;
    el.addEventListener("dragstart", e => { bmDrag = node; e.dataTransfer.effectAllowed = "move"; try { e.dataTransfer.setData("text/plain", node.u || node.t); } catch {} el.classList.add("dragging"); });
    el.addEventListener("dragend", () => { bmDrag = null; el.classList.remove("dragging"); document.querySelectorAll(".drop-in, .drop-before").forEach(x => x.classList.remove("drop-in", "drop-before")); });
    el.addEventListener("contextmenu", e => bmContext(e, node, list));
    if (!node.f) el.addEventListener("dragover", e => { if (!bmDrag || bmDrag === node) return; e.preventDefault(); el.classList.add("drop-before"); });
    if (!node.f) el.addEventListener("dragleave", () => el.classList.remove("drop-before"));
    if (!node.f) el.addEventListener("drop", e => { e.preventDefault(); el.classList.remove("drop-before"); if (bmDrag && bmDrag !== node) bmMove(bmDrag, list, node); });
  }
  function bmDropInto(el, items) {
    let t = null;
    el.addEventListener("dragover", e => { if (!bmDrag || bmDrag.items === items) return; e.preventDefault(); el.classList.add("drop-in"); if (!t) t = setTimeout(() => { if (el.isConnected && bmDrag) el.click(); }, 700); });   // hover a folder to open it while dragging
    el.addEventListener("dragleave", () => { el.classList.remove("drop-in"); clearTimeout(t); t = null; });
    el.addEventListener("drop", e => { e.preventDefault(); e.stopPropagation(); el.classList.remove("drop-in"); clearTimeout(t); t = null; const f = bmFolders().find(x => x.items === items); if (bmDrag) { const nm = f ? f.t : "folder"; bmMove(bmDrag, items); toast("Moved into " + nm); menuClose(0); } });
  }
  function bmRender() {
    const box = $("bms"); box.replaceChildren(); box.hidden = !bmBar;
    $("bmbarT").textContent = bmBar ? "Hide bookmarks bar" : "Show bookmarks bar";
    bms.forEach(b => {
      const e = mk("button", "bm" + (b.f ? " fold" : "")); e.type = "button"; e.title = b.f ? b.t : b.u;
      if (b.f) {
        const ic = mk("span", "bm-f"); ic.innerHTML = FOLDER_SVG; e.append(ic, mk("span", "", b.t || "Folder"));
        e.onclick = ev => { ev.stopPropagation(); const r = e.getBoundingClientRect(); if (menus.some(m => m.level === 0 && m.for === b)) { menuClose(0); return; } const m = menuAt(r.left, r.bottom + 4, 0, bmRows(b.items)); menus[menus.length - 1].for = b; };
        bmDropInto(e, b.items);
      } else {
        const im = mk("img"); im.alt = ""; im.src = favi(b.u); if (redIcon(b.u)) im.classList.add("redic"); im.onerror = () => im.remove();
        e.append(im, mk("span", "", b.t || host(b.u)));
        e.onclick = ev => { if (ev.ctrlKey) newTab(b.u, true); else go(b.u); };
        e.onmousedown = ev => { if (ev.button === 1) ev.preventDefault(); };   // no autoscroll circle
        e.onauxclick = ev => { if (ev.button === 1) { ev.preventDefault(); newTab(b.u, true); } };
      }
      bmDragHooks(e, b, bms);
      box.append(e);
    });
    if (!bms.length) box.append(mk("span", "bm-hint", "Press the star to bookmark a page. Right-click here for a new folder."));
    // the empty part of the bar: drop at the end, or right-click for a new folder
    box.ondragover = e => { if (bmDrag && e.target === box) e.preventDefault(); };
    box.ondrop = e => { if (bmDrag && e.target === box) { e.preventDefault(); bmMove(bmDrag, bms); } };
    box.oncontextmenu = e => { if (e.target !== box && !e.target.classList.contains("bm-hint")) return; e.preventDefault(); menuAt(e.clientX, e.clientY, 0, [{ label: "New folder", act: () => bmNewFolder(bms) }]); };
  }
  function startRender() {
    const q = $("quick"); q.replaceChildren();
    quick.forEach((s, i) => {
      const b = mk("button", "q"); b.type = "button"; b.title = s.u;
      const ic = mk("i", "", (s.n || "?")[0].toUpperCase());
      const im = mk("img"); im.alt = ""; im.src = favi(s.u); im.onload = () => { ic.textContent = ""; ic.append(im); };
      const rm = mk("span", "rm", "×"); rm.setAttribute("role", "button"); rm.title = "Remove";
      rm.onclick = e => { e.stopPropagation(); quick.splice(i, 1); store.set("quick", quick); startRender(); };
      b.append(rm, ic, mk("span", "", s.n)); b.onclick = () => go(s.u); q.append(b);
    });
    const add = mk("button", "q qadd"); add.type = "button"; add.append(mk("i", "", "+"), mk("span", "", "Add"));
    add.onclick = () => {
      const last = tabs.map(t => t.url).filter(Boolean).pop() || (hist[0] && hist[0].u) || "";
      const u = toUrl(prompt("Web address for the shortcut", last) || ""); if (!u) return;
      const n = (prompt("Name", host(u).split(".")[0].replace(/^./, c => c.toUpperCase())) || "").trim().slice(0, 20); if (!n) return;
      quick.push({ n, u }); store.set("quick", quick); startRender();
    };
    q.append(add);
    const r = $("recent"); r.replaceChildren();
    const rec = hist.slice(0, 6);
    if (rec.length) { r.append(mk("h3", "", "Recently visited")); rec.forEach(h => r.append(histRow(h))); }
  }
  function histRow(h) {
    const b = mk("button", "row"); b.type = "button"; b.title = h.u;
    const im = mk("img"); im.alt = ""; im.src = favi(h.u); im.onerror = () => im.replaceWith(mk("span", "fi"));
    b.append(im, mk("b", "", h.t || host(h.u)), mk("span", "", host(h.u)));
    b.onclick = () => { closePops(); go(h.u); };
    return b;
  }
  // prompt() isn't available in Electron: a tiny inline one
  function prompt(label, val) { return window.__prompt ? window.__prompt(label, val) : null; }
  window.__prompt = null;

  /* ---------- panels ---------- */
  const POPS = ["menu", "dlPop", "hiPop", "setPop", "shPop", "sitePop", "sesPop", "dmPop", "exPop"];
  function closePops(except) { POPS.forEach(p => { if (p !== except) $(p).hidden = true; }); }
  function togglePop(id) {
    const open = $(id).hidden; closePops(); $(id).hidden = !open;
    if (open && id === "dlPop") $(id).classList.toggle("dl-fx", fxNow());
    if (open && fxNow()) { const p = $(id); p.querySelectorAll(":scope > .mi").forEach((r, i) => { r.style.animationDelay = (60 + i * 30) + "ms"; }); p.classList.remove("unfold"); void p.offsetWidth; p.classList.add("unfold"); } if (open && id === "dmPop") dmRender(); if (open && id === "hiPop") histRender(); if (open && id === "dlPop") { dlSeen = dls.length; dlBadge(); } if (open && id === "shPop") shRender(); if (open && id === "sitePop") siteRender(); if (open && id === "sesPop") sesRender(); }
  document.addEventListener("mousedown", e => { if (!e.target.closest(".pop") && !e.target.closest("#bMenu, #bDl, #bShield, #urlIc, #stRamBox, .cm")) closePops(); });
  function histRender() {
    const box = $("hiList"); box.replaceChildren();
    if (!hist.length) { box.append(mk("div", "empty", "Nothing here yet.")); return; }
    let day = "";
    hist.slice(0, 200).forEach(h => {
      const d = new Date(h.at).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
      if (d !== day) { day = d; box.append(mk("div", "empty", d)); }
      box.append(histRow(h));
    });
  }
  $("hiClear").onclick = () => { hist = []; store.set("history", hist); histRender(); toast("History cleared"); };
  // downloads
  const dls = [];
  let dlSeen = 0;
  function dlBadge() {
    if (!$("dlPop").hidden) dlSeen = dls.length;
    $("dlN").textContent = dls.filter(y => y.state === "progress").length || (dls.length - dlSeen || "");
  }
  $("dlList").append(mk("div", "empty", "No downloads yet. Files save to your Downloads folder."));
  B.onDl(d => {
    let x = dls.find(y => y.id === d.id); const was = x ? x.state : "";
    if (!x) {
      x = { ...d, row: mk("div", "dl") };
      if (!dls.length) $("dlList").replaceChildren();
      $("dlList").prepend(x.row);
      dls.unshift(x); if (d.state === "progress") toast("Downloading " + d.name);
    } else Object.assign(x, d);
    if (d.state === "completed" && was !== "completed") { toast("Downloaded " + d.name); shardIn(); }
    dlBadge();
    // the downloads button fills with red as active downloads progress
    // (a download whose size the site doesn't say sloshes half-full; a finished one tops it up before it drains)
    { const act = dls.filter(y => y.state === "progress"), liq = $("dlLiq");
      const known = act.filter(y => y.total > 0), tot = known.reduce((a, y) => a + y.total, 0), got = known.reduce((a, y) => a + Math.min(y.got || 0, y.total), 0);
      clearTimeout(liq._drain);
      if (!fxOn) { liq.style.height = "0"; liq.classList.remove("unk"); }
      else if (act.length) {
        liq.classList.toggle("unk", !tot);
        liq.style.height = tot ? Math.max(8, Math.min(100, got / tot * 100)).toFixed(1) + "%" : "55%";
      } else if (d.state === "completed" && was !== "completed") {
        liq.classList.remove("unk"); liq.style.height = "100%";
        liq._drain = setTimeout(() => { liq.style.height = "0"; }, 1100);
      } else { liq.classList.remove("unk"); liq.style.height = "0"; } }
    dlRender(x, was);
  });
  const fmtB = n => n > 1e9 ? (n / 1e9).toFixed(1) + " GB" : n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n < 1000 ? n + " B" : Math.round(n / 1e3) + " KB";
  // Preserve button identity and focus while other downloads change.
  function dlRender(d, was) {
    const e = d.row;
    if (was !== d.state) {
      const name = mk("b", "", d.name);
      name.title = d.name;
      e.replaceChildren(name);
      if (d.state === "progress") {
        const pb = mk("div", "pb");
        pb.append(mk("i"));
        e.append(pb, mk("span"));
      } else if (d.state === "completed") {
        const actions = mk("div", "acts"), error = dlError();
        const open = mk("button"), show = mk("button");
        dlButton(open, "Open", () => B.dlOpen(d.id), error);
        dlButton(show, "Show in folder", () => B.dlShow(d.id), error);
        actions.append(open, show);
        e.append(mk("span", "", ""), actions, error);
      } else e.append(mk("span", "", d.state === "cancelled" ? "Cancelled" : "Failed"));
    }
    if (d.state === "completed") e.querySelector(":scope > span").textContent = fmtB(d.total || d.got) + (d.folder ? " · in " + d.folder : "");   // where Relic put it
    if (d.state === "progress") {
      e.querySelector(".pb i").style.width = (d.total ? Math.min(100, d.got / d.total * 100) : 30) + "%";
      e.querySelector("span").textContent = fmtB(d.got) + (d.total ? " of " + fmtB(d.total) : "");
    }
  }
  function dlError() {
    const error = mk("div", "dl-error");
    error.setAttribute("role", "alert");
    return error;
  }
  function dlButton(button, label, request, error) {
    const folder = label !== "Open";
    button.type = "button";
    button.className = folder ? "dl-action" : "dl-action dl-open";
    const icon = folder
      ? '<path d="M2 19V6a2 2 0 0 1 2-2h5l3 3h7a2 2 0 0 1 2 2v3"/><path class="flap" d="M2 20l3-9h18l-3 9z"/>'
      : '<path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path class="arrow" d="M10 14 21 3M13 3h8v8"/>';
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + icon + '<path class="tick" d="m4 12 5 5L20 6"/></svg>';
    const text = mk("span", "", label);
    button.append(text);
    button.setAttribute("aria-live", "polite");
    button.onclick = async () => {
      if (button.dataset.state) return;
      error.textContent = "";
      button.dataset.state = "busy";
      button.setAttribute("aria-disabled", "true");
      text.textContent = label === "Show in folder" ? "Showing…" : "Opening…";
      const start = performance.now();
      let result;
      try { result = await request(); } catch {}
      // Dispatch immediately, but keep the press visible even on a fast handoff.
      const hold = 480 - (performance.now() - start);
      if (hold > 0) await new Promise(resolve => setTimeout(resolve, hold));
      if (result?.ok) {
        button.dataset.state = "done";
        text.textContent = label === "Show in folder" ? "Shown" : "Opened";
        await new Promise(resolve => setTimeout(resolve, 950));
      } else {
        error.textContent = result?.error || "Couldn’t reach Blackwall. Try restarting the browser.";
      }
      delete button.dataset.state;
      button.removeAttribute("aria-disabled");
      text.textContent = label;
    };
  }
  const folderError = dlError();
  $("dlFolder").parentElement.after(folderError);
  dlButton($("dlFolder"), "Open folder", () => B.dlFolder(), folderError);
  // data shard: a finished download flies from the page into the downloads button, which glitches once
  function shardIn() {
    const btn = $("bDl");
    if (!fxOn || still() || document.hidden || document.body.classList.contains("full")) return;
    const v = $("view").getBoundingClientRect(), b = btn.getBoundingClientRect(); if (!b.width) return;
    const x0 = v.left + v.width / 2, y0 = v.top + v.height * .45, x1 = b.left + b.width / 2 - 9, y1 = b.top + b.height / 2 - 3, lift = Math.min(y0, y1) - 60;
    const at = p => [x0 + (x1 - x0) * p, (1 - p) * (1 - p) * y0 + 2 * (1 - p) * p * lift + p * p * y1];
    const path = [0, .15, .3, .45, .6, .75, .9, 1].map(p => {
      const [x, y] = at(p), [nx, ny] = at(Math.min(p + .05, 1)), ang = p < 1 ? Math.atan2(ny - y, nx - x) * 180 / Math.PI : -20;
      return { transform: "translate(" + x + "px," + y + "px) rotate(" + ang.toFixed(1) + "deg) scale(" + (1.3 - p * .5).toFixed(2) + ")", offset: p };
    });
    for (let k = 0; k < 4; k++) {
      const s = mk("div", "shard" + (k ? " trail" : "")); s.append(mk("i")); s.setAttribute("aria-hidden", "true");
      if (k) s.style.opacity = String(.55 - k * .14);
      document.body.append(s);
      const a = s.animate(path, { duration: 650, delay: k * 35, easing: "cubic-bezier(.55, 0, .45, 1)", fill: "both" });
      a.onfinish = () => {
        s.remove(); if (k) return;
        const n = $("dlN"); btn.classList.remove("hit"); n.classList.remove("bump"); void btn.offsetWidth;
        btn.classList.add("hit"); n.classList.add("bump");
        setTimeout(() => { btn.classList.remove("hit"); n.classList.remove("bump"); }, 450);
      };
    }
  }
  /* ---------- daemon list: sleeping and frozen tabs, opened from RAM in the top row ---------- */
  const dmPid = t => "0x" + (0x3a1 + t.id * 0x2f).toString(16).toUpperCase();
  const dmAgo = t => { const m = Math.max(0, Math.round((Date.now() - (t.seen || Date.now())) / 60000)); return m < 60 ? m + "m" : Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m"; };
  function dmSum() {
    const a = tabs.filter(t => t.asleep).length, f = tabs.filter(t => t.frozen).length, el = $("dmSum");
    el.replaceChildren();
    if (!a && !f) { el.textContent = "all daemons running"; return; }
    el.append(mk("b", "", String(a)), " asleep · ", mk("b", "", String(f)), " frozen");
  }
  function dmRender() {
    const box = $("dmList"), list = tabs.filter(t => t.asleep || t.frozen);
    box.replaceChildren(); dmSum();
    if (!list.length) box.append(mk("div", "empty", "No sleeping or frozen tabs. Sleep all puts every background tab to sleep to free memory."));
    list.forEach(t => {
      const r = mk("div", "dr"), name = t.title || host(t.url) || "Tab";
      const im = mk("img"); im.alt = ""; im.src = t.icon || favi(t.url); im.onerror = () => im.replaceWith(mk("span", "fi", (host(t.url) || "?")[0].toUpperCase()));
      const tx = mk("button", "tx"); tx.type = "button"; tx.title = "Go to this tab"; tx.append(mk("b", "", name), mk("span", "", host(t.url)));
      tx.onclick = () => { closePops(); select(t.id); };
      const right = mk("div"); right.style.cssText = "display:flex;gap:8px;align-items:center";
      const wk = mk("button", "wk", "WAKE"); wk.type = "button"; wk.setAttribute("aria-label", "Wake " + name); wk.onclick = () => dmWake(t, r);
      right.append(mk("span", "st", (t.asleep ? "SLEEP " : "FROZEN ") + dmAgo(t)), wk);
      r.append(mk("span", "pid", dmPid(t)), im, tx, right);
      box.append(r);
    });
  }
  async function dmWake(t, r) {
    if (!tabs.includes(t)) return;
    if (t.frozen) await thaw(t);
    if (t.asleep) { t.asleep = false; t.seen = Date.now(); if (t.url && !t.wv) { t.url = resumeUrl(t); makeView(t); } renderTabs(); }
    if (r) {
      r.classList.add("up", "waking"); r.querySelector(".st").textContent = "RUNNING"; r.querySelector(".wk").hidden = true;
      setTimeout(() => r.classList.remove("waking"), 460);
    }
    const log = $("dmLog"); log.replaceChildren("> wake " + dmPid(t) + " ", mk("span", "ok", "[OK]"), " " + host(t.url));
    dmSum();
  }
  $("dmWake").onclick = () => { const rows = [...$("dmList").querySelectorAll(".dr")]; tabs.filter(t => t.asleep || t.frozen).forEach((t, i) => setTimeout(() => dmWake(t, rows[i]), i * 120)); };
  $("dmSleep").onclick = async () => { await sleepAllNow(); dmRender(); };
  const dmOpen = () => { const r = $("stRamBox").getBoundingClientRect(); $("dmPop").style.right = Math.max(10, innerWidth - r.right - 80) + "px"; togglePop("dmPop"); };
  // settings
  function paintSettings() {
    $("sAd").setAttribute("aria-checked", cfg.adBlock); $("sPop").setAttribute("aria-checked", cfg.popBlock); $("sDark").setAttribute("aria-checked", !!cfg.forceDark); $("darkN").textContent = cfg.darkNeedsRestart ? "Restart Blackwall to finish switching." : "Makes every site dark, even ones without a dark theme."; $("darkR").hidden = !cfg.darkNeedsRestart; $("sEng").value = cfg.search || "google";
    $("sCrSothis").setAttribute("aria-checked", cfg.crSothis !== false);
    $("sIntro").setAttribute("aria-checked", cfg.skipIntro !== false); $("sPoints").setAttribute("aria-checked", cfg.twitchPoints !== false);
    $("sPopOut").setAttribute("aria-checked", cfg.popOut !== false);
    const t = now(); $("adN").textContent = cfg.adBlock ? (t && t.blocked ? t.blocked + " blocked on this tab." : "Stops known ad servers from loading.") : "Ads load normally.";
    paintBar();
  }
  $("sAd").onclick = async () => { cfg = await B.setCfg({ adBlock: !cfg.adBlock }) || cfg; paintSettings(); toast(cfg.adBlock ? "Ad blocking on. Reload to clear ads already shown" : "Ad blocking off"); };
  $("sPop").onclick = async () => { cfg = await B.setCfg({ popBlock: !cfg.popBlock }) || cfg; paintSettings(); };
  $("sDark").onclick = async () => { cfg = await B.setCfg({ forceDark: !cfg.forceDark }) || cfg; paintSettings(); toast(cfg.darkNeedsRestart ? "Restart Blackwall to finish switching" : cfg.forceDark ? "Force dark mode on" : "Force dark mode off"); };
  $("darkR").onclick = () => { save(); B.restart(); };
  $("sCrSothis").onclick = async () => { cfg = await B.setCfg({ crSothis: cfg.crSothis === false }) || cfg; paintSettings(); toast(cfg.crSothis !== false ? "Crunchyroll episodes now go to your Discord status" : "Crunchyroll episodes are no longer sent to your Discord status"); };
  // watching helpers: they take effect when the page next loads
  for (const [id, key, on, off] of [["sIntro", "skipIntro", "Intros and recaps get skipped", "Intros and recaps play"], ["sPoints", "twitchPoints", "Twitch bonus points get claimed for you", "Twitch bonus points left for you to claim"], ["sPopOut", "popOut", "Videos show a Pop out button", "Pop out button hidden"]])
    $(id).onclick = async () => { cfg = await B.setCfg({ [key]: cfg[key] === false }) || cfg; paintSettings(); toast((cfg[key] !== false ? on : off) + ". Reload the page to apply"); };
  $("sEng").onchange = async () => { cfg = await B.setCfg({ search: $("sEng").value }) || cfg; paintSettings(); };
  // default browser: Windows only lets you choose this yourself, so this opens the right page in Settings
  const defPaint = () => B.isDefault().then(on => { $("sDefaultT").textContent = on ? "Blackwall is your default browser" : "Make Blackwall your default browser"; }).catch(() => {});
  $("sDefault").onclick = async () => { await B.defaultOpen(); toast("In Settings, set Blackwall for HTTPS and HTTP (or press Set default)"); setTimeout(defPaint, 8000); };
  defPaint();
  $("sPause").setAttribute("aria-checked", autoPause);
  $("sPause").onclick = () => { autoPause = !autoPause; store.set("autoPause", autoPause); $("sPause").setAttribute("aria-checked", autoPause); toast(autoPause ? "Videos pause when you leave a tab" : "Videos keep playing in other tabs"); };
  // bring Chrome's bookmarks in as a folder on the bar (its folders, and folders inside them, come along)
  $("sImport").onclick = async () => {
    const r = await B.importBookmarks("chrome").catch(() => null);
    if (!r || !r.ok) return toast((r && r.err) || "Couldn't import bookmarks");
    let n = 0; const count = l => l.forEach(x => { if (x.f) count(x.items); else n++; });
    r.profiles.forEach(p => count(p.items));
    if (!n) return toast("Chrome has no bookmarks to bring over");
    const items = r.profiles.length === 1 ? r.profiles[0].items : r.profiles.map(p => ({ f: true, t: "Chrome " + p.prof, items: p.items }));
    bms.push({ f: true, t: "From Chrome", items }); bmSave(); closePops();
    toast(n + " bookmark" + (n === 1 ? "" : "s") + " imported into the From Chrome folder");
  };
  $("sClear").onclick = async () => { $("sClear").disabled = true; await B.clearData(); $("sClear").disabled = false; toast("Cookies and site data cleared"); };
  B.onBlocked(d => { const t = tabs.find(x => x.wcId === d.id); if (t) { t.blocked++; if (d.tracker) t.trackers = (t.trackers || 0) + 1; t.hosts = t.hosts || {}; if (d.host) { const h = t.hosts[d.host] || (t.hosts[d.host] = { n: 0, tr: !!d.tracker }); h.n++; } if (t.id === cur) { shieldSoon(); if (d.tracker) shieldHit(); } } });
  // ad-heavy pages block hundreds of requests while loading: update the shield count once per frame, not per request
  let shQ = 0;
  function shieldSoon() {
    if (shQ) return;
    shQ = requestAnimationFrame(() => {
      shQ = 0; const t = now();
      $("shieldN").textContent = cfg.adBlock && t && t.blocked ? (t.blocked > 99 ? "99+" : String(t.blocked)) : "";
      if (!$("setPop").hidden) paintSettings(); if (!$("shPop").hidden) shRender();
    });
  }
  let popUrl = "";
  B.onPopup(d => { const t = tabs.find(x => x.wcId === d.from); if (!t || t.id !== cur) return; popUrl = d.url; $("popUrl").textContent = d.url.replace(/^https?:\/\//, "").slice(0, 80); $("popNote").hidden = false; clearTimeout(B._pt); B._pt = setTimeout(() => { $("popNote").hidden = true; }, 10000); });
  $("popOpen").onclick = () => { if (popUrl) newTab(popUrl); $("popNote").hidden = true; };
  $("popX").onclick = () => { $("popNote").hidden = true; };
  // menu actions
  /* Chrome extensions (Dec 10 2026): the Extensions panel, and tabs that extensions focus or close */
  async function exRender() {
    const box = $("exList"); if (!box || !window.bwx) return; box.replaceChildren();
    const list = await window.bwx.list().catch(() => []);
    if (!list.length) { box.append(mk("div", "empty", "No extensions yet.")); return; }
    list.forEach(x => {
      const r = mk("div", "exr"); const im = mk("img"); im.alt = ""; if (x.icon && /^data:image\//.test(x.icon)) im.src = x.icon; else im.style.visibility = "hidden";
      const n = mk("div", "exn"); n.append(mk("b", "", x.name), mk("span", "", "Version " + x.version));
      const b = mk("button", "", "Remove"); b.type = "button";
      b.onclick = async () => { b.disabled = true; const ok = await window.bwx.remove(x.id).catch(() => false); toast(ok ? x.name + " removed" : "Couldn't remove " + x.name); exRender(); };
      r.append(im, n, b); box.append(r);
    });
  }
  try { $("exStore").onclick = () => { closePops(); newTab("https://chromewebstore.google.com/category/extensions"); }; } catch {}
  if (window.bwx) {
    window.bwx.onSelect(id => { const t = tabs.find(x => x.wcId === id); if (t) select(t.id); });
    window.bwx.onClose(id => { const t = tabs.find(x => x.wcId === id); if (t) close(t.id); });
  }
  // Dec 12 2026: the + button after the tabs opens a new tab (Home), like Ctrl+T
  try { $("tabAdd").onclick = () => newTab(""); } catch {}
  const ACT = {
    newtab: () => newTab(""), reopen: () => { const u = closed.pop(); if (u) newTab(u); },
    history: () => togglePop("hiPop"), downloads: () => togglePop("dlPop"), settings: () => { togglePop("setPop"); paintSettings(); },
    bmbar: () => { bmBar = !bmBar; store.set("bmBar", bmBar); bmRender(); },
    find: () => findOpen(), zoom: () => zoomBy(0), full: () => B.full(),
    sleepall: () => sleepAllNow(),
    split: () => { if (split && splitShown()) return splitEnd(); const t = now(); if (!t || !t.url) return toast("Open a page first"); const o = tabs.filter(x => x.id !== t.id && x.url).sort((x, y) => (y.seen || 0) - (x.seen || 0))[0]; if (!o) return toast("Open another tab to split with"); splitStart(t.id, o.id); },
    sessions: () => togglePop("sesPop"),
    extensions: () => { togglePop("exPop"); exRender(); },
    update: async () => { toast("Checking for updates…"); const u = await B.updCheck().catch(() => null); if (!u) return toast("Couldn't check for updates"); if (u.state === "ready") toast("Blackwall " + u.latest + " is ready. It installs when you close Blackwall"); else if (u.state === "current") toast("Blackwall " + u.version + " is up to date"); else toast("Couldn't update: " + (u.err || "try again later")); }
  };
  document.querySelectorAll("#menu .mi").forEach(b => b.onclick = () => { closePops(); (ACT[b.dataset.a] || (() => {}))(); });
  function zoomBy(d) { const t = now(); if (!t || !t.wv) return; t.zoom = d === 0 ? 1 : Math.max(.3, Math.min(3, Math.round((t.zoom + d) * 10) / 10)); try { t.wv.setZoomFactor(t.zoom); } catch {} paintBar(); toast("Zoom " + Math.round(t.zoom * 100) + "%"); }
  // find on page
  function findOpen() { const t = now(); if (!t || !t.wv) return; $("find").hidden = false; $("findQ").focus(); $("findQ").select(); }
  function findClose() { $("find").hidden = true; const t = now(); try { t && t.wv && t.wv.stopFindInPage("clearSelection"); } catch {} }
  $("findQ").addEventListener("input", () => { const t = now(), q = $("findQ").value; if (!t || !t.wv) return; if (q) t.wv.findInPage(q); else { t.wv.stopFindInPage("clearSelection"); $("findN").textContent = ""; } });
  $("findQ").addEventListener("keydown", e => { const t = now(); if (e.key === "Enter" && t && t.wv && $("findQ").value) t.wv.findInPage($("findQ").value, { forward: !e.shiftKey, findNext: true }); if (e.key === "Escape") findClose(); });
  $("findDn").onclick = () => { const t = now(); if (t && t.wv && $("findQ").value) t.wv.findInPage($("findQ").value, { findNext: true }); };
  $("findUp").onclick = () => { const t = now(); if (t && t.wv && $("findQ").value) t.wv.findInPage($("findQ").value, { forward: false, findNext: true }); };
  $("findX").onclick = findClose;

  /* ---------- buttons and keys ---------- */
  $("bBack").onclick = () => { const t = now(); try { if (t && t.wv && t.wv.canGoBack()) { t.bfDir = -1; t.wv.goBack(); } } catch {} };
  $("bFwd").onclick = () => { const t = now(); try { if (t && t.wv && t.wv.canGoForward()) { t.bfDir = 1; t.wv.goForward(); } } catch {} };
  const reloadFx = () => { if (fxNow()) { const b = $("bReload"); b.classList.remove("spin"); void b.offsetWidth; b.classList.add("spin"); setTimeout(() => b.classList.remove("spin"), 600); } };
  // Reload. A YouTube video carries on from where it was instead of starting over.
  async function reloadTab(t) {
    if (!t || !t.wv) return;
    if (isYtWatch(t.url) && !t.frozen) {
      let at = -1;
      try { at = await Promise.race([t.wv.executeJavaScript(`(() => { const v = document.querySelector("video"); return v && isFinite(v.currentTime) ? (v.duration && v.currentTime > v.duration - 8 ? 0 : v.currentTime) : -1; })()`), new Promise(r => setTimeout(() => r(-1), 800))]); } catch {}
      if (at >= 5) {
        t.ytAt = at;
        try { await t.wv.executeJavaScript("location.replace(" + JSON.stringify(resumeUrl(t)) + ")"); return; } catch {}
      }
    }
    try { t.wv.reload(); } catch {}
  }
  $("bReload").onclick = () => { const t = now(); if (!t || !t.wv) return; if (t.loading) t.wv.stop(); else { reloadFx(); reloadTab(t); } };
  $("bHome").onclick = goHome;
  // cloakz button: switch to an open cloakz.dev tab, or open it (middle-click: background tab)
  { const cz = $("bCloakz"), CZ = "https://cloakz.dev/";
    const img = cz.querySelector("img"), bad = () => cz.classList.add("nofile"); img.onerror = bad; if (img.complete && !img.naturalWidth) bad();
    const isCz = u => /^https?:\/\/(www\.)?cloakz\.dev\/?([?#]|$)/i.test(u || "");   // the site's front page, not a game on it
    const blink = () => { cz.classList.remove("blink"); void cz.offsetWidth; cz.classList.add("blink"); setTimeout(() => cz.classList.remove("blink"), 550); };
    cz.onclick = () => { blink(); const t = tabs.find(x => isCz(x.url)); if (t) select(t.id); else newTab(CZ); };
    cz.onmousedown = e => { if (e.button === 1) e.preventDefault(); };
    cz.onauxclick = e => { if (e.button === 1) { e.preventDefault(); blink(); newTab(CZ, true); } };
  }
  $("homeBtn").onclick = goHome;
  /* ---------- Translate to English ----------
     Click the button by the star: the page's words are swapped for English in place (links and layout stay as they are).
     Text that turns up later (scrolling, new comments) is picked up too. Click again for the original. Stays on for the
     rest of that site in that tab until you switch it off. */
  const TR_COLLECT = force => `(() => {
    const S = window.__bwTr || (window.__bwTr = { nodes: [], orig: [], tv: [], idx: new Map(), dirty: true, mo: null });
    S.on = true;
    if (!S.mo && document.body) { S.mo = new MutationObserver(() => { S.dirty = true; }); S.mo.observe(document.body, { childList: true, subtree: true, characterData: true }); }
    if (!${force} && !S.dirty) return [];
    S.dirty = false;
    const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|CODE|PRE|TEXTAREA|SVG|MATH|KBD|SAMP|VAR|IFRAME|CANVAS|INPUT|SELECT|OPTION|TEMPLATE)$/;
    const out = [];
    if (!document.body) return out;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode(n) {
      if (n.nodeType === 1) return (SKIP.test(n.tagName) || n.isContentEditable || n.getAttribute("translate") === "no" || n.classList.contains("notranslate") || n.getAttribute("aria-hidden") === "true" && !n.textContent.trim()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      const v = n.nodeValue; return v && v.trim().length > 1 && /\\p{L}/u.test(v) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    } });
    for (let n = w.nextNode(); n && out.length < 1500; n = w.nextNode()) {
      let i = S.idx.get(n);
      if (i != null && (n.nodeValue === S.tv[i] || n.nodeValue === S.orig[i] && S.tv[i] === "")) continue;   // done, or waiting
      if (i == null) { i = S.nodes.length; S.nodes.push(n); S.idx.set(n, i); }
      S.orig[i] = n.nodeValue; S.tv[i] = "";
      out.push([i, n.nodeValue.trim().replace(/\\s+/g, " ")]);
    }
    if (out.length >= 1500) S.dirty = true;
    return out;
  })()`;
  const TR_APPLY = pairs => `((P) => { const S = window.__bwTr; if (!S || !S.on) return; for (const [i, txt] of P) { const n = S.nodes[i], o = S.orig[i]; if (!n || !n.isConnected || txt == null || n.nodeValue !== o) continue; const lead = o.match(/^\\s*/)[0], trail = o.match(/\\s*$/)[0]; S.tv[i] = lead + txt + trail; n.nodeValue = S.tv[i]; } })(${JSON.stringify(pairs)})`;
  const TR_RESTORE = `(() => { const S = window.__bwTr; if (!S) return; S.on = false; if (S.mo) S.mo.disconnect(); S.nodes.forEach((n, i) => { if (n && S.tv[i] && n.nodeValue === S.tv[i]) n.nodeValue = S.orig[i]; }); delete window.__bwTr; })()`;
  const trHost = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  async function trRun(t, quiet, force) {
    if (!t || !t.wv || t.trBusy) return;
    t.tr = true; t.trBusy = true; if (t.id === cur) paintBar();
    let items = null, done = 0, failed = false;
    try {
      items = await t.wv.executeJavaScript(TR_COLLECT(!!force));
      if (Array.isArray(items) && items.length) {
        const batches = []; let b = [], n = 0;
        for (const it of items) { if (b.length && (n + it[1].length > 3800 || b.length >= 100)) { batches.push(b); b = []; n = 0; } b.push(it); n += it[1].length; }
        if (b.length) batches.push(b);
        for (const bt of batches) {
          if (!t.tr || !t.wv) break;
          const res = await B.translate(bt.map(x => x[1]));
          if (res && res.err === 429) { failed = "limited"; break; }
          if (!Array.isArray(res)) { failed = true; break; }
          await t.wv.executeJavaScript(TR_APPLY(bt.map((x, k) => [x[0], res[k]]))).catch(() => {});
          done += bt.length;
        }
      }
    } catch {}
    t.trBusy = false;
    if (failed && !done) { if (!quiet) toast(failed === "limited" ? "Google Translate is turning away your connection right now (this often happens on a VPN). Try again in a while" : "Couldn't reach the translator. Check your connection and try again"); if (!quiet) { t.tr = false; t.trSite = ""; t.wv && t.wv.executeJavaScript(TR_RESTORE).catch(() => {}); } }
    else if (!quiet) toast(Array.isArray(items) && items.length ? "Translated to English" : "Nothing to translate on this page");
    if (t.id === cur) paintBar();
  }
  function trOff(t) {
    t.tr = false; t.trSite = "";
    if (t.wv) t.wv.executeJavaScript(TR_RESTORE).catch(() => {});
    toast("Showing the original"); paintBar();
  }
  async function trAfterLoad(t) {
    if (!t.wv) return;
    try { t.lang = String(await t.wv.executeJavaScript(`(document.documentElement.lang || (document.querySelector('meta[http-equiv="content-language" i]') || {}).content || "")`) || "").trim(); } catch { t.lang = ""; }
    if (t.trSite && trHost(t.url) === t.trSite && !t.tr) trRun(t, true, true);   // still on the site you translated: keep it in English
    else if (t.id === cur) paintBar();
  }
  $("bTr").onclick = () => { const t = now(); if (!t || !t.wv) return; if (t.tr) trOff(t); else { t.trSite = trHost(t.url); trRun(t, false, true); } };
  setInterval(() => { const t = now(); if (t && t.tr && !t.trBusy && t.wv && !document.hidden) trRun(t, true, false); }, 1500);   // new text on a translated page
  $("bStar").onclick = bmToggle;
  $("bShield").onclick = () => togglePop("shPop");
  $("urlIc").addEventListener("click", () => { if (now() && now().url) togglePop("sitePop"); });
  $("bDl").onclick = () => togglePop("dlPop");
  $("bMenu").onclick = () => togglePop("menu");
  $("urlForm").onsubmit = e => { e.preventDefault(); const v = $("url").value; try { sgClose(); } catch {} $("url").blur(); go(v); };
  $("url").addEventListener("focus", () => setTimeout(() => $("url").select(), 0));
  // copy flash: copying from the address bar sends a red scan across it
  const urlCopied = () => {
    if (!fxOn || still()) return;
    const f = $("urlForm"); f.classList.remove("flash"); void f.offsetWidth; f.classList.add("flash");
    clearTimeout(urlCopied.t); urlCopied.t = setTimeout(() => f.classList.remove("flash"), 1150);
  };
  $("url").addEventListener("copy", urlCopied); $("url").addEventListener("cut", urlCopied);
  $("url").addEventListener("keydown", e => { if (e.key === "Escape") { if (sgOpen()) { sgClose(); e.preventDefault(); return; } $("url").blur(); paintBar(); } });
  /* address bar suggestions while typing: your history and bookmarks first, then the search engine's suggestions */
  const sgBox = document.createElement("div"); sgBox.className = "sg"; sgBox.id = "sg"; sgBox.hidden = true; sgBox.setAttribute("role", "listbox"); document.body.append(sgBox);
  const SG_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  const SG_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  let sgItems = [], sgSel = -1, sgTyped = "", sgSeq = 0, sgTimer = null;
  const sgOpen = () => !sgBox.hidden;
  function sgClose() { sgBox.hidden = true; sgItems = []; sgSel = -1; clearTimeout(sgTimer); sgSeq++; }
  function sgFlat(list, out = []) { list.forEach(n => { if (n.f) sgFlat(n.items || [], out); else if (n.u) out.push({ u: n.u, t: n.t || host(n.u) }); }); return out; }
  function sgLocal(q) {
    const ql = q.toLowerCase(), seen = new Set(), out = [];
    const hit = x => (x.u && x.u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").includes(ql)) || (x.t && x.t.toLowerCase().includes(ql));
    for (const x of sgFlat(bms)) if (out.length < 3 && hit(x) && !seen.has(x.u)) { seen.add(x.u); out.push({ k: "bm", u: x.u, t: x.t }); }
    for (const h of hist) { if (out.length >= 4) break; if (hit(h) && !seen.has(h.u)) { seen.add(h.u); out.push({ k: "hi", u: h.u, t: h.t || host(h.u) }); } }
    return out;
  }
  function sgPaint() {
    sgBox.textContent = "";
    if (!sgItems.length) { sgBox.hidden = true; return; }
    const r = $("urlForm").getBoundingClientRect();
    sgBox.style.left = r.left + "px"; sgBox.style.top = (r.bottom + 6) + "px"; sgBox.style.width = r.width + "px";
    sgItems.forEach((it, i) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "sg-r" + (i === sgSel ? " on" : ""); b.setAttribute("role", "option");
      if (it.k === "q") {
        const ic = document.createElement("span"); ic.className = "sg-i"; ic.innerHTML = SG_SEARCH;
        const t = document.createElement("span"); t.className = "sg-t";
        const ql = sgTyped.toLowerCase();
        if (it.q.toLowerCase().startsWith(ql) && ql) { t.append(it.q.slice(0, sgTyped.length)); const s = document.createElement("b"); s.textContent = it.q.slice(sgTyped.length); t.append(s); }
        else t.textContent = it.q;
        b.append(ic, t);
      } else {
        const f = favi(it.u); let ic;
        if (f) { ic = document.createElement("img"); ic.className = "sg-i"; ic.src = f; ic.alt = ""; ic.onerror = () => { const s = document.createElement("span"); s.className = "sg-i"; s.innerHTML = SG_CLOCK; ic.replaceWith(s); }; }
        else { ic = document.createElement("span"); ic.className = "sg-i"; ic.innerHTML = SG_CLOCK; }
        const t = document.createElement("span"); t.className = "sg-t"; t.textContent = it.t || it.u;
        const u = document.createElement("span"); u.className = "sg-u"; u.textContent = (it.k === "bm" ? "★ " : "") + it.u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
        b.append(ic, t, u);
      }
      b.onmousedown = e => e.preventDefault();   // keep the focus in the bar
      b.onclick = () => sgGo(it);
      b.onmousemove = () => { if (sgSel !== i) { sgSel = i; [...sgBox.children].forEach((c, j) => c.classList.toggle("on", j === i)); } };
      sgBox.append(b);
    });
    sgBox.hidden = false;
  }
  function sgGo(it) { sgClose(); $("url").blur(); go(it.k === "q" ? it.q : it.u); }
  function sgUpdate() {
    const q = $("url").value; sgTyped = q;
    if (!q.trim() || document.activeElement !== $("url")) { sgClose(); return; }
    const mine = ++sgSeq, local = sgLocal(q.trim());
    sgItems = [{ k: "q", q: q.trim() }, ...local]; sgSel = -1; sgPaint();
    clearTimeout(sgTimer);
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q.trim())) return;   // a full address: no search suggestions
    sgTimer = setTimeout(async () => {
      let list = []; try { list = (await B.suggest(q.trim())) || []; } catch {}
      if (mine !== sgSeq) return;   // typed more since
      const have = new Set([q.trim().toLowerCase()]);
      const qs = list.filter(s => { const l = s.toLowerCase(); if (have.has(l)) return false; have.add(l); return true; }).slice(0, 6).map(s => ({ k: "q", q: s }));
      const keepSel = sgSel >= 0 ? sgItems[sgSel] : null;
      sgItems = [sgItems[0], ...qs.slice(0, 4), ...local, ...qs.slice(4)].slice(0, 10);
      sgSel = keepSel ? sgItems.indexOf(keepSel) : -1;
      sgPaint();
    }, 120);
  }
  $("url").addEventListener("input", sgUpdate);
  $("url").addEventListener("blur", () => setTimeout(sgClose, 120));
  $("url").addEventListener("keydown", e => {
    if (!sgOpen() || !sgItems.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = sgItems.length; sgSel = e.key === "ArrowDown" ? (sgSel + 1) % n : (sgSel <= 0 ? n - 1 : sgSel - 1);
      const it = sgItems[sgSel]; $("url").value = it.k === "q" ? it.q : it.u;
      [...sgBox.children].forEach((c, j) => c.classList.toggle("on", j === sgSel));
    } else if (e.key === "Enter" && sgSel >= 0) { e.preventDefault(); sgGo(sgItems[sgSel]); }
    else if (e.key === "Delete" && e.shiftKey && sgSel >= 0 && sgItems[sgSel].k === "hi") {   // Shift+Delete removes a history entry from the list
      e.preventDefault(); const u = sgItems[sgSel].u; hist = hist.filter(h => h.u !== u); store.set("history", hist); sgItems.splice(sgSel, 1); sgSel = Math.min(sgSel, sgItems.length - 1); sgPaint();
    }
  });
  window.addEventListener("resize", () => { if (sgOpen()) sgPaint(); });
  $("sForm").onsubmit = e => { e.preventDefault(); const v = $("sq").value; $("sq").value = ""; go(v); };
  $("wMin").onclick = () => B.min();
  $("wMax").onclick = () => B.max();
  $("wClose").onclick = () => B.close();
  document.querySelector(".drag").ondblclick = () => B.max(); document.querySelector(".head").ondblclick = e => { if (!e.target.closest(".wbtns")) B.max(); };
  B.onWin(s => { window.winFront = s.front; document.body.classList.toggle("full", !!s.full); });
  function key(k) {
    const t = now(), wv = t && t.wv;
    if (k === "ctrl+t") newTab("");
    else if (k === "ctrl+w") { if (t) close(t.id); }
    else if (k === "ctrl+l") { $("url").focus(); }
    else if (k === "ctrl+r" || k === "f5") { if (wv) { reloadFx(); reloadTab(now()); } }
    else if (k === "ctrl+shift+t") ACT.reopen();
    else if (k === "ctrl+tab" || k === "ctrl+shift+tab") { const i = tabs.findIndex(x => x.id === cur); const n = tabs[(i + (k === "ctrl+tab" ? 1 : tabs.length - 1)) % tabs.length]; if (n) select(n.id); }
    else if (/^ctrl\+[1-9]$/.test(k)) { const n = +k.slice(-1); const x = n === 9 ? tabs[tabs.length - 1] : tabs[n - 1]; if (x) select(x.id); }
    else if (k === "ctrl+d") bmToggle();
    else if (k === "ctrl+h") togglePop("hiPop");
    else if (k === "ctrl+j") togglePop("dlPop");
    else if (k === "ctrl+f") findOpen();
    else if (k === "ctrl+=" || k === "ctrl++") zoomBy(.1);
    else if (k === "ctrl+-") zoomBy(-.1);
    else if (k === "ctrl+0") zoomBy(0);
    else if (k === "f11") B.full();
    else if (k === "f12") { try { wv && wv.openDevTools(); } catch {} }
    else if (k === "alt+arrowleft") $("bBack").click();
    else if (k === "alt+arrowright") $("bFwd").click();
    else if (k === "alt+home") $("bHome").click();
  }
  B.onKey(key);
  document.addEventListener("keydown", e => {
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    let combo = null;
    if (c && !e.altKey) combo = e.shiftKey ? (k === "t" ? "ctrl+shift+t" : k === "tab" ? "ctrl+shift+tab" : null) : (["t", "w", "l", "r", "tab", "d", "h", "j", "f", "=", "+", "-", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"].includes(k) ? "ctrl+" + k : null);
    else if (k === "f5" || k === "f11" || k === "f12") combo = k;
    else if (e.altKey && !c && (k === "arrowleft" || k === "arrowright" || k === "home")) combo = "alt+" + k;
    else if (k === "escape") { closePops(); if (!$("find").hidden) findClose(); }
    if (combo) { e.preventDefault(); key(combo); }
  });
  B.onOpen(d => { const from = now(); const t = newTab(d.url, d.bg); if (t && from && from.g) { const i = tabs.indexOf(t); tabs.splice(i, 1); tabs.splice(tabs.indexOf(from) + 1, 0, t); t.g = from.g; groupTidy(); renderTabs(); save(); } });

  // a small in-app prompt (Electron has no window.prompt)
  window.__prompt = null;
  (() => {
    const wrap = mk("div", "pop"); wrap.style.cssText = "top:120px;left:50%;right:auto;transform:translateX(-50%);width:380px"; wrap.hidden = true;
    const lab = mk("h4"), inp = mk("input"); inp.style.cssText = "width:100%;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--surface2);color:var(--ink);font:14px var(--f-body);outline:none;user-select:text";
    const row = mk("div"); row.style.cssText = "display:flex;justify-content:flex-end;gap:14px;margin-top:10px"; const ok = mk("button", "", "OK"), no = mk("button", "", "Cancel");
    ok.style.cssText = "color:var(--accent);font-weight:700"; no.style.cssText = "color:var(--muted)"; row.append(no, ok); wrap.append(lab, inp, row); document.body.append(wrap);
    let res = null;
    window.__askAsync = (label, val) => new Promise(r => { lab.textContent = label; inp.value = val || ""; wrap.hidden = false; inp.focus(); inp.select(); res = r; });
    const done = v => { wrap.hidden = true; if (res) { const r = res; res = null; r(v); } };
    ok.onclick = () => done(inp.value); no.onclick = () => done(null);
    inp.addEventListener("keydown", e => { if (e.key === "Enter") done(inp.value); if (e.key === "Escape") done(null); });
  })();
  // the shortcut "Add" button uses the in-app prompt
  const addOrig = startRender;
  startRender = function () {
    addOrig();
    const add = document.querySelector("#quick .qadd"); if (!add) return;
    add.onclick = async () => {
      const last = (hist[0] && hist[0].u) || "";
      const u = toUrl(await window.__askAsync("Web address for the shortcut", last) || ""); if (!u) return;
      const n = ((await window.__askAsync("Name", host(u).split(".")[0].replace(/^./, c => c.toUpperCase()))) || "").trim().slice(0, 20); if (!n) return;
      quick.push({ n, u }); store.set("quick", quick); startRender();
    };
  };

  /* (Home clock taken out Nov 30 2026) */

  /* ---------- sleeping tabs: background tabs you haven't looked at for a while are unloaded to free memory ---------- */
  let sleepMin = store.get("sleepMin", 5);
  const MINI_KEEP = 30 * 60e3;   // the paused video in the mini player keeps its page this long after you left it
  const miniHolds = t => t.id === miniT && Date.now() - (t.seen || 0) < MINI_KEEP;
  // a tab nobody is using: not on screen, no sound, not in the mini player, still loaded
  const idle = t => t.id !== cur && !!t.wv && !t.audible && !t.loading && !miniHolds(t) && !(inSplit(t.id) && splitShown());
  // a paused video on YouTube or Twitch picks up again after a reload; on other sites its place could be lost, so those only freeze
  const canSleep = t => idle(t) && !t.typed && (!t.bgPaused || isYtWatch(t.url) || /(^|\.)twitch\.tv$/.test(host(t.url)));
  // before a tab stops: how far down you were, and whether something you typed would be lost (only yes or no leaves the page)
  const NOTE_JS = `(() => {
    const search = e => e.type === "search" || /search|^q$|query/i.test((e.name || "") + " " + (e.id || "") + " " + (e.getAttribute("role") || "") + " " + (e.getAttribute("aria-label") || "") + " " + (e.placeholder || ""));
    const typed = [...document.querySelectorAll("textarea, input:not([type]), input[type=text], input[type=email], input[type=url], input[type=tel], input[type=number], input[type=password]")].some(e => !e.readOnly && e.offsetParent && e.value.trim() && e.value !== e.defaultValue && !search(e))
      || [...document.querySelectorAll('[contenteditable=""], [contenteditable=true], [contenteditable=plaintext-only]')].some(e => e.offsetParent && e.textContent.replace(/[\\s\\u200b\\ufeff]/g, ""));
    return { typed, y: Math.round(scrollY) };
  })()`;
  async function note(t) {
    if (t.frozen || !t.wv) return;   // noted just before it froze
    const r = await Promise.race([t.wv.executeJavaScript(NOTE_JS).catch(() => null), new Promise(res => setTimeout(() => res(null), 1500))]);
    if (r) { t.typed = r.typed; t.y = r.y; }
  }
  function unload(t) { try { t.wv.remove(); } catch {} t.wv = null; t.wcId = 0; t.asleep = true; t.frozen = false; t.bgPaused = false; }
  async function sleepTick(now_) {
    if (!sleepMin && !now_) return 0;
    const cut = now_ ? Infinity : Date.now() - sleepMin * 60e3; let n = 0;
    await Promise.all(tabs.filter(t => idle(t) && (now_ || (t.seen || Date.now()) <= cut)).map(async t => { await note(t); if (tabs.includes(t) && canSleep(t)) { unload(t); n++; } }));
    if (n) renderTabs();
    return n;
  }
  async function sleepAllNow() { const n = await sleepTick(true); toast(n ? n + " background tab" + (n === 1 ? "" : "s") + " put to sleep" : "Nothing to put to sleep"); setTimeout(statsTick, 1500); }
  setInterval(() => sleepTick(), 60e3);
  // memory limit: when Blackwall is using more than this, the background tab you left longest ago goes to sleep (one at a time)
  let ramCap = +store.get("ramCap", 1536) || 0;
  async function ramGuard() {
    if (!ramCap) return;
    const st = await B.stats().catch(() => null); if (!st || (st.ramMB || 0) <= ramCap) return;
    const old = tabs.filter(t => canSleep(t) && Date.now() - (t.seen || 0) > 60e3).sort((x, y) => (x.seen || 0) - (y.seen || 0))[0];
    if (!old) return;
    await note(old); if (!tabs.includes(old) || !canSleep(old)) return;
    unload(old); renderTabs();
  }
  setInterval(ramGuard, 20e3);
  $("sRam").value = String(ramCap);
  $("sRam").onchange = () => { ramCap = +$("sRam").value || 0; store.set("ramCap", ramCap); ramGuard(); toast(ramCap ? "Background tabs sleep when Blackwall passes " + (ramCap / 1024) + " GB" : "No memory limit"); };
  $("sSleep").value = String(sleepMin);
  $("sSleep").onchange = () => { sleepMin = +$("sSleep").value || 0; store.set("sleepMin", sleepMin); sleepTick(); toast(sleepMin ? "Tabs sleep after " + sleepMin + " minutes in the background" : "Tabs never sleep"); };

  /* ---------- frozen tabs: background tabs stop running scripts (but stay loaded) until you come back ---------- */
  const FREEZE_AFTER = 2 * 60e3;
  let freezeOn = store.get("freeze", true);
  function thaw(t) {
    if (!t || !t.frozen) return Promise.resolve();
    t.frozen = false;
    return B.freeze(t.wcId, false).catch(() => {}).then(() => renderTabs());
  }
  async function freezeTick() {
    if (!freezeOn) return;
    const cut = Date.now() - FREEZE_AFTER;
    for (const t of tabs) {
      if (t.frozen || !t.wcId || !idle(t) || (t.seen || Date.now()) > cut) continue;
      await note(t); if (!tabs.includes(t) || !idle(t)) continue;
      if (await B.freeze(t.wcId, true).catch(() => false)) { t.frozen = true; renderTabs(); }
    }
  }
  setInterval(freezeTick, 30e3);
  $("sFreeze").setAttribute("aria-checked", freezeOn);
  $("sFreeze").onclick = () => {
    freezeOn = !freezeOn; store.set("freeze", freezeOn); $("sFreeze").setAttribute("aria-checked", freezeOn);
    if (freezeOn) freezeTick(); else tabs.forEach(t => thaw(t));
    toast(freezeOn ? "Background tabs freeze after 2 minutes" : "Background tabs keep running");
  };

  /* ---------- top-row stats ---------- */
  // memory is measured every 5 s (it walks every process); the uptime clock ticks locally in between
  let upBase = 0, upAt = 0;
  async function statsTick() {
    if (document.hidden) return;   // minimised: nothing to show
    const st = await B.stats().catch(() => null); if (!st) return;
    const mb = st.ramMB || 0, ram = $("stRam");
    ram.textContent = mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB"; ram.classList.toggle("hot", mb > 3072);
    upBase = st.upS; upAt = Date.now(); upTick();
  }
  function upTick() {
    if (!upAt || document.hidden) return;
    const u = upBase + Math.floor((Date.now() - upAt) / 1000), h = Math.floor(u / 3600), m = Math.floor(u % 3600 / 60), sec = u % 60;
    $("stUp").textContent = h + ":" + String(m).padStart(2, "0") + ":" + String(sec).padStart(2, "0");
  }
  setInterval(upTick, 1000);
  // weather: temperature and sky for the city picked in Dusk; hover for feels-like and today's high / low
  const WXW = c => c <= 1 ? "CLEAR" : c <= 3 ? "CLOUDY" : c <= 48 ? "FOG" : c <= 57 ? "DRIZZLE" : c <= 67 ? "RAIN" : c <= 77 ? "SNOW" : c <= 82 ? "SHOWERS" : c <= 86 ? "SNOW" : "STORM";
  async function wxTick() {
    const w = await B.weather().catch(() => null), box = $("stWxBox");
    box.hidden = !w || w.t == null; if (box.hidden) return;
    $("stWx").textContent = Math.round(w.t) + "\u00B0" + w.unit + " " + WXW(w.code);
    box.title = w.city + " · feels " + Math.round(w.feel) + "\u00B0 · high " + Math.round(w.hi) + "\u00B0 · low " + Math.round(w.lo) + "\u00B0";
  }
  wxTick(); setInterval(wxTick, 10 * 60000);
  // your Discord call, from Dusk: faces in the top bar, the full list on hover
  let callNow = null, chEl = null, chT = 0;
  const callIcons = m => [m.deaf ? "deafened" : m.muted ? "muted" : "", m.live ? "live" : "", m.cam ? "camera" : ""].filter(Boolean).join(" · ");
  function callRender(c) {
    callNow = c; const box = $("stCallBox"); box.hidden = !c; if (!c) { chHide(0); return; }
    const ms = c.members, talk = ms.some(m => m.speaking && !m.me);
    $("stCall").textContent = ms.length; box.classList.toggle("talk", talk);
    const av = $("stCallAv"); av.textContent = "";
    ms.slice(0, 4).forEach(m => { const i = mk("img"); i.alt = ""; i.referrerPolicy = "no-referrer"; i.src = m.avatar; if (m.speaking) i.className = "on"; av.append(i); });
    if (ms.length > 4) { const x = mk("span"); x.textContent = "+" + (ms.length - 4); av.append(x); }
    box.title = ""; box.setAttribute("aria-label", "Discord call: " + ms.map(m => m.name).join(", "));
    if (chEl) chFill();
  }
  function chFill() {
    const c = callNow; if (!c || !chEl) return;
    chEl.textContent = "";
    const row = mk("div", "row"); const k = mk("span", "k"); k.textContent = "In your call"; const n = mk("b"); n.textContent = c.members.length; row.append(k, n);
    const w = mk("div", "ch-where"); w.textContent = [c.name, c.guild].filter(Boolean).join(" · ");
    const ul = mk("ul");
    c.members.forEach(m => { const li = mk("li", m.speaking ? "on" : ""); const i = mk("img"); i.alt = ""; i.referrerPolicy = "no-referrer"; i.src = m.avatar; const b = mk("b"); b.textContent = m.name + (m.me ? " (you)" : ""); const e = mk("em"); e.textContent = callIcons(m); li.append(i, b, e); ul.append(li); });
    chEl.append(row, w, ul);
  }
  function chShow() {
    clearTimeout(chT); if (!callNow) return;
    if (!chEl) { chEl = mk("div", "bh ch-pop"); chEl.setAttribute("role", "tooltip"); chEl.onmouseenter = () => clearTimeout(chT); chEl.onmouseleave = () => chHide(); document.body.append(chEl); }
    const r = $("stCallBox").getBoundingClientRect();
    chEl.style.top = (r.bottom + 8) + "px"; chEl.style.left = Math.max(8, Math.min(r.left - 60, innerWidth - 280)) + "px";
    chFill();
  }
  function chHide(ms) { clearTimeout(chT); chT = setTimeout(() => { if (chEl) { chEl.remove(); chEl = null; } }, ms ?? 160); }
  $("stCallBox").addEventListener("mouseenter", chShow); $("stCallBox").addEventListener("mouseleave", () => chHide());
  $("stCallBox").addEventListener("focus", chShow); $("stCallBox").addEventListener("blur", () => chHide(0));
  B.onCall && B.onCall(callRender); B.call().then(c => callRender(c || null)).catch(() => {});
  async function pingTick() {
    const t = now(), el = $("stPing");
    if (!t || !/^https?:/.test(t.url)) { el.textContent = "--"; el.className = ""; ecgState("idle"); return; }
    const ms = await B.ping(t.url).catch(() => null);
    el.textContent = ms == null ? "--" : ms + "ms"; el.className = ms == null ? "" : ms < 80 ? "good" : ms > 250 ? "hot" : "";
    ecgState(ms == null ? "dead" : "alive");
  }
  // ping heartbeat: a small monitor line that beats while the site answers and flatlines red when it doesn't
  const ecgY = Array(60).fill(8); let ecgQ = [], ecgNow = "idle", ecgN = 0;
  function ecgState(s) { ecgNow = s; $("ecg").classList.toggle("idle", s === "idle"); $("ecg").classList.toggle("dead", s === "dead"); }
  setInterval(() => {
    const el = $("ecg"); el.hidden = !fxNow(); if (el.hidden || document.hidden) return;
    if (ecgNow === "alive" && ++ecgN % 24 === 0) ecgQ.push(8, 4, 13, 1, 11, 8);
    ecgY.shift(); ecgY.push(ecgQ.length ? ecgQ.shift() : 8);
    $("ecgP").setAttribute("d", "M" + ecgY.map((y, x) => x + " " + y).join(" L"));
  }, 50);
  $("stRamBox").onclick = dmOpen;
  $("stRamBox").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dmOpen(); } };
  statsTick(); setInterval(statsTick, 5000); setTimeout(pingTick, 2500); setInterval(pingTick, 10000);

  /* ---------- tab switch: tear lines (a quick red glitch, about a third of a second) ---------- */
  let glitchOn = store.get("glitch", true);
  function tear(el) {
    if (!glitchOn || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const box = $("tear"); box.replaceChildren();
    for (let k = 0; k < 5; k++) { const s = mk("span"); s.style.top = (Math.random() * 95) + "%"; s.style.height = (2 + Math.random() * 9) + "px"; s.style.animationDelay = (k * 30) + "ms"; box.append(s); }
    clearTimeout(tear.t); tear.t = setTimeout(() => box.replaceChildren(), 520);
    if (el) { el.classList.remove("tearin"); void el.offsetWidth; el.classList.add("tearin"); setTimeout(() => el.classList.remove("tearin"), 420); }
  }
  let ufxOn = store.get("ufx", true); $("urlForm").classList.toggle("nofx", !ufxOn); $("sUfx").setAttribute("aria-checked", ufxOn);
  $("sUfx").onclick = () => { ufxOn = !ufxOn; store.set("ufx", ufxOn); $("urlForm").classList.toggle("nofx", !ufxOn); $("sUfx").setAttribute("aria-checked", ufxOn); };
  $("sGlitch").setAttribute("aria-checked", glitchOn);
  $("sGlitch").onclick = () => { glitchOn = !glitchOn; store.set("glitch", glitchOn); $("sGlitch").setAttribute("aria-checked", glitchOn); if (glitchOn) tear(now() ? now().wv : $("start")); };

  /* ---------- mouse battery next to RAM (the reader came from Sothis) ---------- */
  let batt = { state: "checking" };
  const BATT_STATES = {
    checking: ["Checking your mouse…", ""],
    asleep: ["Not responding", "Your mouse is asleep or disconnected. Move it, then click to refresh."],
    none: ["No mouse found", "Plug in its receiver or cable, or pick your brand in Settings, then click to refresh."],
    unsupported: ["Not supported", "Your mouse is connected, but it doesn't share its battery level."],
    error: ["Couldn't read", "Wake the mouse and click to refresh."]
  };
  const battAgo = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? "just now" : m === 1 ? "1 minute ago" : m < 60 ? m + " minutes ago" : Math.round(m / 60) + " h ago"; };
  function battRender(b) {
    if (b) batt = b;
    const box = $("stBattBox"), ok = batt.state === "ok", p = ok ? Math.round(batt.percent) : 0;
    box.hidden = batt.state === "off";
    box.classList.toggle("low", ok && !batt.charging && p <= 20);
    box.classList.toggle("chg", ok && !!batt.charging);
    $("stBatt").textContent = ok ? p + "%" : "--%";
    $("stBatt").classList.toggle("hot", ok && !batt.charging && p <= 20);
    $("stBattLvl").style.width = ok ? "calc(" + Math.max(p, 6) + "% - 2px)" : "0";
    $("stBattBolt").hidden = !(ok && batt.charging);
    let tip;
    if (ok) tip = "Mouse battery " + p + "% (" + (batt.stale ? "asleep, last reading" : batt.charging ? (p >= 100 ? "fully charged" : "charging") : "on battery") + ")\n" + (batt.product || "Mouse") + (batt.connection ? " · " + batt.connection : "");
    else { const [l, n] = BATT_STATES[batt.state] || BATT_STATES.error; tip = "Mouse battery: " + l + (n || batt.message ? "\n" + (batt.state === "error" && batt.message ? batt.message : n) : ""); }
    tip += "\n" + (batt.checking ? "Checking…" : (batt.at ? "Updated " + battAgo(batt.at) + ". " : "") + "Click to refresh.");
    box.title = tip; box.setAttribute("aria-label", tip.split("\n")[0]);
  }
  let battBusy = false;
  async function battNow() {
    if (battBusy || batt.state === "off") return;
    battBusy = true; $("stBattBox").classList.add("busy");
    battRender(Object.assign({}, batt, { checking: true }));
    try { battRender(await B.battRefresh()); } catch {} finally { battBusy = false; $("stBattBox").classList.remove("busy"); }
  }
  $("stBattBox").onclick = battNow;
  $("stBattBox").onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); battNow(); } };
  B.onBatt(battRender);
  B.batt().then(b => { if (!b) return; $("sBatt").value = b.brand || "auto"; $("sLowAlert").setAttribute("aria-checked", b.lowAlert !== false); battRender(b); }).catch(() => {});
  setInterval(() => { if (!document.hidden) battRender(); }, 30000);   // keeps "Updated … ago" current
  $("sBatt").onchange = async () => { const v = await B.battBrand($("sBatt").value).catch(() => null); if (v) $("sBatt").value = v; toast(v === "off" ? "Mouse battery hidden" : "Checking your mouse…"); };
  $("sLowAlert").onclick = async () => { const on = $("sLowAlert").getAttribute("aria-checked") !== "true"; const v = await B.battAlert(on).catch(() => on); $("sLowAlert").setAttribute("aria-checked", !!v); toast(v ? "You'll be told at 20% and 10%" : "Low battery alerts off"); };
  // hover: the last 3 days and roughly how long it has left
  let bhEl = null, bhT = 0;
  const bhLeft = h => h >= 48 ? "about " + Math.round(h / 24) + " days left" : h >= 20 ? "about a day left" : h >= 2 ? "about " + Math.round(h) + " hours left" : "under 2 hours left";
  async function bhShow() {
    clearTimeout(bhT);
    if (!bhEl) { bhEl = mk("div", "bh"); bhEl.setAttribute("role", "tooltip"); bhEl.onmouseenter = () => clearTimeout(bhT); bhEl.onmouseleave = () => bhHide(); document.body.append(bhEl); }
    const r = $("stBattBox").getBoundingClientRect();
    bhEl.style.top = (r.bottom + 8) + "px"; bhEl.style.left = Math.max(8, Math.min(r.left - 40, innerWidth - 270)) + "px";
    let d = { points: [], estimate: null }; try { d = await B.battHistory(); } catch {}
    if (!bhEl) return;
    const ok = batt.state === "ok", e = d.estimate;
    const sub = !ok ? (BATT_STATES[batt.state] || BATT_STATES.error)[0] : batt.charging ? "Charging" : e && e.hoursLeft ? bhLeft(e.hoursLeft) : "On battery · learning how fast it drains";
    const now = Date.now(), span = 3 * 864e5, W = 240, H = 64, pts = (d.points || []).filter(x => x.t >= now - span);
    let chart;
    if (pts.length < 2) chart = `<text x="${W / 2}" y="${H / 2 + 4}" text-anchor="middle" class="none">History builds up over the next few hours</text>`;
    else {
      const X = t => ((t - (now - span)) / span) * W, Y = v => H - 4 - (v / 100) * (H - 8);
      const line = pts.map((x, i) => (i ? "L" : "M") + X(x.t).toFixed(1) + "," + Y(x.p).toFixed(1)).join(" ");
      chart = [25, 50, 75].map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" class="gr"/>`).join("") + `<path d="${line}" class="ln"/>` + pts.filter(x => x.c).map(x => `<circle cx="${X(x.t).toFixed(1)}" cy="${Y(x.p).toFixed(1)}" r="1.6" class="cg"/>`).join("");
    }
    bhEl.innerHTML = `<div class="row"><span class="k">Mouse battery</span><b>${ok ? Math.round(batt.percent) + "%" : "—"}</b></div><div class="sub"></div><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${chart}</svg><div class="ft">Last 3 days · pale dots: charging · click the badge to refresh</div>`;
    bhEl.querySelector(".sub").textContent = sub;
  }
  function bhHide(ms) { clearTimeout(bhT); bhT = setTimeout(() => { if (bhEl) { bhEl.remove(); bhEl = null; } }, ms ?? 160); }
  $("stBattBox").addEventListener("mouseenter", bhShow);
  $("stBattBox").addEventListener("mouseleave", () => bhHide());
  $("stBattBox").addEventListener("focus", bhShow);
  $("stBattBox").addEventListener("blur", () => bhHide(0));

  /* ---------- netrunner: a short "breach" when Blackwall opens, and a glitch on the shield when it flatlines a tracker ---------- */
  let bootOn = store.get("bootFx", true), hitOn = store.get("shieldFx", true), hitAt = 0;
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  function bootFx() {
    if (!bootOn || SOLO || calm()) return;
    const b = mk("div", "boot"); b.setAttribute("aria-hidden", "true");
    const term = mk("div", "term"), n = tabs.filter(t => t.url).length;
    // each line is filled in as it appears, by which time the real version and blocklist size have arrived
    const lines = [
      () => ["> BLACKWALL " + (cfg.version || "") + "  //  netrunner interface", ""],
      () => ["> jacking in .................. ", "OK"],
      () => ["> raising ICE: " + (cfg.iceCount ? cfg.iceCount.toLocaleString("en-US") + " " : "") + "ad & tracker servers ", cfg.adBlock === false ? "OFFLINE" : "ARMED"],
      () => [n ? "> restoring " + n + " tab" + (n === 1 ? "" : "s") + " ............ " : "> loading Home ............... ", "OK"],
      () => ["> breach complete", ""]
    ];
    const rows = lines.map(() => { const d = mk("div"); term.append(d); return d; });
    const logo = mk("div", "logo");
    for (const c of ["", "ghost g1", "ghost g2"]) { const im = mk("img", c); im.alt = ""; im.src = "assets/blackwall-big.png"; logo.append(im); }
    const slices = mk("div", "slices");
    for (let i = 0; i < 14; i++) { const s = mk("i"); s.style.setProperty("--dx", ((i % 2 ? 1 : -1) * (60 + Math.random() * 60)).toFixed(0) + "%"); s.style.animationDelay = (Math.random() * 90 | 0) + "ms"; slices.append(s); }
    b.append(mk("div", "sweep"), term, logo, mk("div", "word", "Blackwall"), mk("div", "skip", "click or press any key to skip"), slices);
    document.body.append(b);
    const timers = [], at = (ms, f) => timers.push(setTimeout(f, ms));
    const end = () => {
      if (b.classList.contains("out")) return;
      timers.forEach(clearTimeout); removeEventListener("keydown", end, true);
      b.classList.add("out"); setTimeout(() => b.remove(), 520);
    };
    rows.forEach((d, i) => at(120 + i * 140, () => { const [a, ok] = lines[i](); d.append(a, mk("span", "ok", ok)); d.classList.add("on"); }));
    at(820, () => b.classList.add("logo-in"));
    at(1250, () => b.classList.add("shine"));   // Dec 3 2026: one light sweep through the B
    at(2100, end);
    b.addEventListener("mousedown", end);
    addEventListener("keydown", end, true);
  }
  function shieldHit() {
    if (!hitOn || document.hidden || calm()) return;
    const t0 = Date.now(); if (t0 - hitAt < 2500) return; hitAt = t0;   // busy pages: at most once every 2.5 s
    const s = $("bShield"), n = $("shieldN");
    s.classList.remove("hit"); n.classList.remove("bump"); void s.offsetWidth; s.classList.add("hit"); n.classList.add("bump");
    setTimeout(() => s.classList.remove("hit"), 450);
    const r = s.getBoundingClientRect(), z = mk("span", "zap", "TRACKER FLATLINED"); z.setAttribute("aria-hidden", "true");
    z.style.right = Math.max(4, innerWidth - r.right) + "px"; z.style.top = (r.bottom + 2) + "px";
    document.body.append(z); setTimeout(() => z.remove(), 950);
  }
  $("sBoot").setAttribute("aria-checked", bootOn);
  $("sBoot").onclick = () => { bootOn = !bootOn; store.set("bootFx", bootOn); $("sBoot").setAttribute("aria-checked", bootOn); toast(bootOn ? "Start-up breach plays next time Blackwall opens" : "Start-up breach off"); };
  $("sFx2").setAttribute("aria-checked", fxOn);
  $("sFx2").onclick = () => { fxOn = !fxOn; store.set("fx2", fxOn); $("sFx2").setAttribute("aria-checked", fxOn); toast(fxOn ? "Netrunner touches on" : "Netrunner touches off"); };
  $("sShFx").setAttribute("aria-checked", hitOn);
  $("sShFx").onclick = () => { hitOn = !hitOn; store.set("shieldFx", hitOn); $("sShFx").setAttribute("aria-checked", hitOn); if (hitOn) { hitAt = 0; shieldHit(); } toast(hitOn ? "The shield glitches when it stops a tracker" : "Shield glitch off"); };

  /* ---------- mute a tab ---------- */
  function muteTab(t) { t.muted = !t.muted; try { t.wv && t.wv.setAudioMuted(t.muted); } catch {} renderTabs(); miniTick(); if (t.muted) flatline(t); toast(t.muted ? "Tab muted" : "Tab unmuted"); }
  // mute: a sound wave over the tab's speaker flattens out
  function flatline(t) {
    if (!fxNow()) return;
    const btn = document.querySelector('#tabs .tab[data-id="' + t.id + '"] .snd'); const o = fxOver(btn, "flat", 700, '<svg viewBox="0 0 24 24"><path/></svg>'); if (!o) return;
    const path = o.querySelector("path"), t0 = performance.now();
    const step = now => {
      const p = Math.min((now - t0) / 380, 1), a = 1 - p;
      let d = "M2 12"; for (let x = 2; x <= 22; x += 1) d += " L" + x + " " + (12 + Math.sin(x * 1.1 + now / 60) * 6 * a * Math.sin(Math.PI * (x - 2) / 20)).toFixed(1);
      path.setAttribute("d", d);
      if (p < 1) requestAnimationFrame(step); else setTimeout(() => { o.style.opacity = "0"; }, 150);
    };
    requestAnimationFrame(step);
  }

  /* ---------- split view: two tabs side by side; drag the bar in the middle to resize ---------- */
  let split = null;   // { a, b, r }
  function inSplit(id) { return !!split && id != null && (split.a === id || split.b === id); }
  function splitShown() { return !!split && inSplit(cur) && tabs.some(t => t.id === split.a) && tabs.some(t => t.id === split.b); }
  function splitStart(a, b) {
    split = { a, b, r: store.get("splitR", .5) }; const o = tabs.find(t => t.id === b); if (o) { o.asleep = false; o.bgPaused = false; } select(a);
    if (fxNow()) { const c = mk("div", "slicecut"); c.setAttribute("aria-hidden", "true"); c.style.left = "calc(" + (split.r * 100) + "% - 1px)"; $("view").append(c); setTimeout(() => c.remove(), 480); }
    toast("Split view. Drag the middle bar to resize");
  }

  /* ---------- signal lost: the internet drops (a static burst, then a badge until it's back) ---------- */
  let sig = null;
  function signal(off) {
    if (!fxOn) return;
    if (off) {
      if (sig) return;
      sig = mk("div", "siglost"); sig.setAttribute("role", "status");
      const cv = mk("canvas"); cv.width = 190; cv.height = 60;
      const b = mk("b", fxNow() ? "gl" : "", "SIGNAL LOST"), s = mk("span", "", "waiting for the internet…");
      sig.append(cv, b, s); $("view").append(sig);
      requestAnimationFrame(() => sig && sig.classList.add("on"));
      if (fxNow()) {
        const cx = cv.getContext("2d"), img = cx.createImageData(cv.width, cv.height), t0 = performance.now(); cv.style.opacity = ".55";
        const fuzz = now => {
          for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255 | 0, red = Math.random() < .08; img.data[i] = red ? 227 : v; img.data[i + 1] = red ? 25 : v; img.data[i + 2] = red ? 47 : v; img.data[i + 3] = 255; }
          cx.putImageData(img, 0, 0);
          if (now - t0 < 700) requestAnimationFrame(fuzz); else cv.style.opacity = "0";
        };
        requestAnimationFrame(fuzz);
      }
      const el = sig; setTimeout(() => { if (sig === el) { b.classList.remove("gl"); el.classList.add("small"); } }, 3000);
    } else if (sig) {
      const el = sig; sig = null;
      el.classList.add("small", "back"); el.querySelector("b").classList.remove("gl"); el.querySelector("b").textContent = "BACK ONLINE"; el.querySelector("span").textContent = "";
      setTimeout(() => el.classList.remove("on"), 1400); setTimeout(() => el.remove(), 1800);
    }
  }
  addEventListener("offline", () => signal(true));
  addEventListener("online", () => signal(false));
  function splitEnd() { split = null; layoutSplit(); renderTabs(); }
  function layoutSplit() {
    const on = splitShown();
    document.body.classList.toggle("splitting", on);
    tabs.forEach(t => { if (t.wv) { t.wv.style.left = ""; t.wv.style.width = ""; t.wv.classList.remove("pane", "focus"); } });
    $("splitBar").hidden = !on;
    if (!on) return;
    const A = tabs.find(t => t.id === split.a), Z = tabs.find(t => t.id === split.b);
    for (const t of [A, Z]) { if (t.url && !t.wv) { const r = resumeUrl(t); if (r !== t.url) t.url = r; makeView(t); } t.asleep = false; t.seen = Date.now(); thaw(t); }
    const r = split.r;
    A.wv.classList.remove("off"); Z.wv.classList.remove("off");
    A.wv.style.left = "0"; A.wv.style.width = `calc(${r * 100}% - 3px)`;
    Z.wv.style.left = `calc(${r * 100}% + 3px)`; Z.wv.style.width = `calc(${(1 - r) * 100}% - 3px)`;
    A.wv.classList.add("pane"); Z.wv.classList.add("pane");
    (cur === A.id ? A : Z).wv.classList.add("focus");
    $("splitBar").style.left = `calc(${r * 100}% - 3px)`;
  }
  $("splitBar").addEventListener("pointerdown", e => {
    e.preventDefault(); const bar = $("splitBar"); bar.setPointerCapture(e.pointerId); document.body.classList.add("dragsplit");
    const rect = $("view").getBoundingClientRect();
    const mv = ev => { if (!split) return; split.r = Math.max(.2, Math.min(.8, (ev.clientX - rect.left) / rect.width)); layoutSplit(); };
    const up = () => { bar.removeEventListener("pointermove", mv); document.body.classList.remove("dragsplit"); if (split) store.set("splitR", split.r); };
    bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up, { once: true }); bar.addEventListener("pointercancel", up, { once: true });
  });
  $("splitBar").ondblclick = () => { if (split) { split.r = .5; store.set("splitR", .5); layoutSplit(); } };
  $("splitX").onclick = e => { e.stopPropagation(); splitEnd(); };

  /* ---------- mini player: a video or song playing (or paused) in a tab you've left ---------- */
  const MINI_JS = `(() => { const vs = [...document.querySelectorAll("video, audio")]; const v = vs.find(x => !x.paused && !x.ended) || vs.find(x => x.dataset.sbPaused) || vs.find(x => x.currentTime > 1 && !x.ended); if (!v) return { has: false }; return { has: true, paused: v.paused, cur: v.currentTime || 0, dur: isFinite(v.duration) ? v.duration : 0, yt: !!document.querySelector(".ytp-next-button") }; })()`;
  const miniDo = (t, js) => { tabRun(t, `(() => { const vs = [...document.querySelectorAll("video, audio")]; const v = vs.find(x => !x.paused && !x.ended) || vs.find(x => x.dataset.sbPaused) || vs.find(x => x.currentTime > 1) || vs[0]; if (!v) return null; ${js} return 1; })()`, true).then(() => setTimeout(miniTick, 150)).catch(() => {}); };
  const ytId = u => { try { const x = new URL(u); if (/youtu\.be$/.test(x.hostname)) return x.pathname.slice(1); return x.searchParams.get("v") || (x.pathname.match(/^\/(shorts|live)\/([\w-]+)/) || [])[2] || ""; } catch { return ""; } };
  const fmt = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, "0"); return h ? h + ":" + String(m).padStart(2, "0") + ":" + x : m + ":" + x; };
  let miniT = null, miniBusy = false;
  function miniPick() {
    const shown = new Set([cur]); if (splitShown()) { shown.add(split.a); shown.add(split.b); }
    return tabs.filter(t => t.wv && !shown.has(t.id) && !t.miniX && !t.frozen && (t.audible || t.bgPaused)).sort((x, y) => (y.audible - x.audible) || ((y.seen || 0) - (x.seen || 0)))[0] || null;
  }
  async function miniTick() {
    if (miniBusy) return; miniBusy = true;
    try {
      const t = miniPick();
      if (!t) { $("mini").hidden = true; miniT = null; return; }
      const st = await tabRun(t, MINI_JS);
      if (!st || !st.has) { t.bgPaused = false; if (!t.audible) { $("mini").hidden = true; miniT = null; } return; }
      if (miniT !== t.id) {
        miniT = t.id; const id = ytId(t.url);
        const im = $("miniImg"); im.onerror = () => { im.onerror = () => { im.onerror = null; im.src = "assets/blackwall.png"; }; im.classList.add("ico"); im.src = id && t.icon ? t.icon : "assets/blackwall.png"; };
        im.classList.toggle("ico", !id); im.src = id ? "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg" : (t.icon || favi(t.url) || "assets/blackwall.png");
      }
      $("miniT").textContent = (t.title || host(t.url)).replace(/ - YouTube$/, "");
      $("miniS").textContent = host(t.url) + (st.dur ? " · " + fmt(st.cur) + " / " + fmt(st.dur) : "");
      $("miniBar").style.width = st.dur ? Math.min(100, st.cur / st.dur * 100) + "%" : "0";
      $("miniPlayI").innerHTML = st.paused ? '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>' : '<path d="M8 5v14M16 5v14"/>';
      $("miniPlay").setAttribute("aria-label", st.paused ? "Play" : "Pause");
      $("miniNext").title = st.yt ? "Next video" : "Forward 10 seconds";
      $("miniMute").innerHTML = t.muted ? ICON_MUTE : ICON_SND; $("miniMute").title = t.muted ? "Unmute" : "Mute";
      if ($("mini").hidden && fxNow()) { const m = $("mini"); m.classList.remove("dropin"); void m.offsetWidth; m.classList.add("dropin"); }
      $("mini").hidden = false;
    } finally { miniBusy = false; }
  }
  const miniTab = () => tabs.find(t => t.id === miniT);
  $("miniPlay").onclick = () => { const t = miniTab(); if (t) miniDo(t, `delete v.dataset.sbPaused; if (v.paused) v.play().catch(() => {}); else v.pause();`); };
  $("miniBack").onclick = () => { const t = miniTab(); if (t) miniDo(t, `v.currentTime = Math.max(0, v.currentTime - 10);`); };
  $("miniNext").onclick = () => { const t = miniTab(); if (t) miniDo(t, `const n = document.querySelector(".ytp-next-button"); if (n && n.offsetParent !== null) n.click(); else v.currentTime = Math.min(v.duration || 1e9, v.currentTime + 10);`); };
  $("miniMute").onclick = () => { const t = miniTab(); if (t) muteTab(t); };
  $("miniPip").onclick = () => { const t = miniTab(); if (t) pipTab(t); };
  $("miniGo").onclick = $("miniTx").onclick = () => { const t = miniTab(); if (t) select(t.id); };
  $("miniX").onclick = () => { const t = miniTab(); if (t) { t.miniX = true; miniDo(t, `v.pause();`); } $("mini").hidden = true; miniT = null; };
  setInterval(miniTick, 1000);
  // it starts at the bottom middle; drag it to a corner or anywhere down the middle (it remembers), so it never sits on what you need, like Twitch chat's box
  (() => {
    const m = $("mini"), C = ["bc", "mc", "tc", "br", "bl", "tr", "tl"];
    const setCorner = c => { if (!C.includes(c)) c = "bc"; C.forEach(k => m.classList.toggle("at-" + k, k === c)); m.style.left = m.style.top = m.style.right = m.style.bottom = ""; try { localStorage.setItem("bw.miniSpot", c); } catch {} };
    let start = "bc"; try { start = localStorage.getItem("bw.miniSpot") || "bc"; } catch {}
    setCorner(start);
    let drag = null;
    const move = e => {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      if (!drag.moved) { drag.moved = true; document.body.classList.add("bw-dragmini"); m.classList.add("dragging"); }
      const pr = drag.pr;
      const L = Math.max(0, Math.min(pr.width - m.offsetWidth, e.clientX - pr.left - drag.dx)), T = Math.max(0, Math.min(pr.height - m.offsetHeight, e.clientY - pr.top - drag.dy));
      m.style.right = m.style.bottom = "auto"; m.style.left = L + "px"; m.style.top = T + "px";
    };
    const end = () => {
      if (!drag) return; const d = drag; drag = null;
      removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      document.body.classList.remove("bw-dragmini"); m.classList.remove("dragging");
      if (!d.moved) return;
      const r = m.getBoundingClientRect(), cx = r.left + r.width / 2 - d.pr.left, cy = r.top + r.height / 2 - d.pr.top;
      const fx = cx / d.pr.width, fy = cy / d.pr.height, mid = fx > 1 / 3 && fx < 2 / 3;
      setCorner(mid ? (fy < 1 / 3 ? "tc" : fy < 2 / 3 ? "mc" : "bc") : (fy < .5 ? "t" : "b") + (fx < .5 ? "l" : "r"));
      // the click at the end of a drag doesn't also open the tab
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      m.addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => m.removeEventListener("click", stop, { capture: true }), 60);
    };
    m.addEventListener("pointerdown", e => {
      if (e.button !== 0 || e.target.closest(".ctl")) return;   // its buttons just work as before
      const r = m.getBoundingClientRect(), par = m.offsetParent || m.parentElement;
      drag = { x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, pr: par.getBoundingClientRect(), moved: false };
      addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
    });
  })();

  /* ---------- taskbar popup buttons (volume, play/pause, mute): they act on the tab that's playing ---------- */
  function thumbTab() { const c = now(); return (c && c.wv && c.audible ? c : null) || tabs.find(t => t.wv && t.audible) || miniTab() || (c && c.wv ? c : null); }
  const thumbTick = () => { const t = thumbTab(); B.thumb(t && t.wcId ? { id: t.wcId, muted: !!t.muted } : null); };
  B.onThumb(a => { if (a === "mute") { const t = thumbTab(); if (t) muteTab(t); } thumbTick(); });
  setInterval(thumbTick, 1500);

  /* ---------- shield: what was blocked on this page ---------- */
  async function shRender() {
    const t = now(), box = $("shList"); box.replaceChildren();
    $("shSite").textContent = t && t.url ? host(t.url) : "Home";
    $("shT").textContent = t ? (t.trackers || 0) : 0; $("shA").textContent = t ? Math.max(0, (t.blocked || 0) - (t.trackers || 0)) : 0;
    const info = t && t.url ? await B.siteGet(t.url).catch(() => null) : null;
    $("shOnRow").hidden = !info; if (info) $("shOn").setAttribute("aria-checked", info.shield && cfg.adBlock);
    $("shRedRow").hidden = !info; if (info) $("shRed").setAttribute("aria-checked", !!info.red);
    $("shNote").textContent = !cfg.adBlock ? "Ad and tracker blocking is off everywhere (Settings)." : info && !info.shield ? "The shield is off for this site." : "Ads and trackers are stopped before they load, and leftover ad boxes are hidden.";
    if (cfg.adBlock && (!info || info.shield) && B.adInfo) B.adInfo().then(i => { if (i && i.rules && !$("shPop").hidden) $("shNote").textContent = "Ads and trackers are stopped before they load, and leftover ad boxes are hidden. " + (i.rules + i.hiders).toLocaleString() + " filter rules active."; }).catch(() => {});
    const rows = Object.entries((t && t.hosts) || {}).sort((x, y) => y[1].n - x[1].n);
    if (!rows.length) { box.append(mk("div", "empty", t && t.url ? "Nothing blocked on this page yet." : "Open a page to see what gets blocked.")); return; }
    for (const [h, v] of rows.slice(0, 40)) { const r = mk("div", "shr"); r.append(mk("span", "tag" + (v.tr ? " tr" : ""), v.tr ? "Tracker" : "Ad"), mk("span", "h", h), mk("b", "", String(v.n))); box.append(r); }
  }
  $("shOn").onclick = async () => {
    const t = now(); if (!t || !t.url) return;
    if (!cfg.adBlock) { cfg = await B.setCfg({ adBlock: true }) || cfg; }
    const info = await B.siteGet(t.url); await B.siteSet({ url: t.url, key: "shield", val: !info.shield });
    toast(!info.shield ? "Shield on for " + host(t.url) : "Shield off for " + host(t.url) + ". Reloading");
    try { t.wv && t.wv.reload(); } catch {} shRender(); paintBar();
  };
  $("shRed").onclick = async () => {
    const t = now(); if (!t || !t.url) return;
    const info = await B.siteGet(t.url).catch(() => null); if (!info) return;
    await B.siteSet({ url: t.url, key: "red", val: !info.red });
    cfg = await B.cfg().catch(() => null) || cfg;   // the tab icon follows your choice
    toast(host(t.url) + (!info.red ? " is now blood red. Reloading" : " is back to its own colours. Reloading"));
    try { t.wv && t.wv.reload(); } catch {} renderTabs(); bmRender(); shRender();
  };
  $("shSet").onclick = () => { togglePop("setPop"); paintSettings(); };

  /* ---------- this site: permissions, pop-ups, its cookies ---------- */
  const PERM_NAMES = { camera: "Camera", mic: "Microphone", location: "Location", notifications: "Notifications" };
  async function siteRender() {
    const t = now(); if (!t || !t.url) { $("sitePop").hidden = true; return; }
    const secure = /^https:/.test(t.url);
    $("siHost").textContent = host(t.url) || t.url;
    $("siSec").textContent = secure ? "Connection is secure" : "Connection isn't secure: don't enter passwords or card details here";
    $("siSec").classList.toggle("bad", !secure);
    const info = await B.siteGet(t.url).catch(() => null);
    const box = $("siPerms"); box.replaceChildren();
    if (!info) return;
    for (const k of Object.keys(PERM_NAMES)) {
      const r = mk("div", "set"); const tx = mk("div", "tx"); tx.append(mk("b", "", PERM_NAMES[k])); r.append(tx);
      const s = mk("select"); s.setAttribute("aria-label", PERM_NAMES[k]);
      for (const [v, l] of [["ask", "Ask"], ["allow", "Allow"], ["block", "Block"]]) { const o = mk("option", "", l); o.value = v; s.append(o); }
      s.value = info.perms[k]; s.onchange = async () => { await B.siteSet({ url: t.url, key: k, val: s.value }); toast(PERM_NAMES[k] + ": " + s.options[s.selectedIndex].text + ". Reload the page if it's open"); };
      r.append(s); box.append(r);
    }
    $("siPop").setAttribute("aria-checked", !info.popups);
  }
  $("siPop").onclick = async () => { const t = now(); if (!t) return; const info = await B.siteGet(t.url); await B.siteSet({ url: t.url, key: "popups", val: !info.popups }); siteRender(); toast(info.popups ? "Pop-ups allowed on " + host(t.url) : "Pop-ups blocked on " + host(t.url)); };
  $("siClear").onclick = async () => { const t = now(); if (!t) return; $("siClear").disabled = true; await B.siteClear(t.url); $("siClear").disabled = false; toast("Cookies and data cleared for " + host(t.url) + ". Reloading"); try { t.wv && t.wv.reload(); } catch {} };
  // a site asking for the camera, mic, location or notifications
  const permQ = [];
  function permShow() {
    const d = permQ[0]; if (!d) { $("permNote").hidden = true; return; }
    const what = d.kinds.map(k => PERM_NAMES[k].toLowerCase()).join(" and ");
    $("permTx").textContent = d.site + " wants to use your " + what; $("permNote").hidden = false;
  }
  const permReply = allow => { const d = permQ.shift(); if (d) B.permAnswer({ id: d.id, allow, remember: true }); permShow(); };
  B.onPerm(d => { permQ.push(d); permShow(); });
  $("permY").onclick = () => permReply(true); $("permN").onclick = () => permReply(false);

  /* ---------- sessions: save a set of tabs by name and open them again in one click ---------- */
  let sessions = store.get("sessions", []); if (!Array.isArray(sessions)) sessions = [];
  const sesSave = () => store.set("sessions", sessions);
  const sesSnap = () => { const tl = tabs.filter(t => t.url); return { tabs: tl.map(t => ({ url: resumeUrl(t), title: t.title || "", g: t.g || 0 })), groups: groups.filter(g => tl.some(t => t.g === g.id)).map(g => ({ id: g.id, name: g.name, color: g.color, collapsed: false })), at: Date.now() }; };
  function sesRender() {
    const box = $("sesList"); box.replaceChildren();
    if (!sessions.length) { box.append(mk("div", "empty", "Save the tabs you have open as a session, then open them all again from here.")); return; }
    for (const s of sessions) {
      const r = mk("div", "ses"); const b = mk("button", "ses-o"); b.type = "button";
      const ic = mk("div", "ses-i"); (s.tabs || []).slice(0, 3).forEach(x => { const im = mk("img"); im.alt = ""; im.src = favi(x.url); im.onerror = () => im.remove(); ic.append(im); });
      const tx = mk("div", "tx"); tx.append(mk("b", "", s.name), mk("span", "", (s.tabs || []).length + " tab" + ((s.tabs || []).length === 1 ? "" : "s") + " · " + new Date(s.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })));
      b.append(ic, tx); b.title = (s.tabs || []).map(x => x.title || host(x.url)).join("\n"); b.onclick = () => { closePops(); sesOpen(s, false); };
      const more = mk("button", "ib"); more.type = "button"; more.setAttribute("aria-label", "Session options"); more.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>';
      more.onclick = e => { e.stopPropagation(); const rc = more.getBoundingClientRect(); menuAt(rc.left - 150, rc.bottom + 4, 0, [
        { label: "Open in new tabs", act: () => { closePops(); sesOpen(s, false); } },
        { label: "Replace my tabs with this", act: () => { closePops(); sesOpen(s, true); } },
        "-",
        { label: "Update with my open tabs", act: () => { const n = sesSnap(); if (!n.tabs.length) return toast("No tabs open"); Object.assign(s, n); sesSave(); sesRender(); toast("Session " + s.name + " updated"); } },
        { label: "Rename", act: async () => { const n = await window.__askAsync("Session name", s.name); if (n != null && n.trim()) { s.name = n.trim().slice(0, 40); sesSave(); sesRender(); } } },
        { label: "Delete", act: () => { sessions = sessions.filter(x => x !== s); sesSave(); sesRender(); toast("Session deleted"); } }
      ]); };
      r.append(b, more); box.append(r);
    }
  }
  $("sesNew").onclick = async () => {
    const n = sesSnap(); if (!n.tabs.length) return toast("Open some tabs first");
    const name = await window.__askAsync("Name this session", "");
    if (name == null) return;
    sessions.unshift(Object.assign({ id: Date.now(), name: name.trim().slice(0, 40) || "Session " + (sessions.length + 1) }, n)); sesSave(); sesRender();
    toast("Saved " + n.tabs.length + " tab" + (n.tabs.length === 1 ? "" : "s") + " as " + sessions[0].name);
  };
  function sesOpen(s, replace) {
    if (!s.tabs || !s.tabs.length) return;
    if (replace) { split = null; const keep = tabs.filter(t => t.lock); tabs.forEach(t => { if (t.wv && !t.lock) t.wv.remove(); }); tabs.splice(0, tabs.length, ...keep); groups = []; }
    const gmap = {}; for (const g of s.groups || []) { const ng = { id: Date.now() + Math.floor(Math.random() * 1e6), name: g.name, color: g.color, collapsed: false }; gmap[g.id] = ng.id; groups.push(ng); }
    let first = null;
    for (const x of s.tabs) { const t = { id: ++seq, url: x.url, title: x.title || "", icon: "", loading: false, audible: false, wv: null, blocked: 0, wcId: 0, zoom: 1, g: gmap[x.g] || 0 }; tabs.push(t); if (!first) first = t; }
    groupTidy(); select(first.id);   // the others load when you open them
    toast("Opened " + s.name);
  }

  /* ---------- version number in the menu ---------- */
  B.updGet().then(u => { if (u && u.version) $("verT").textContent = "v" + u.version; }).catch(() => {});

  /* ---------- start ---------- */
  // every Blackwall window shares bookmarks, history, shortcuts and sessions: pick up changes made in another one
  window.addEventListener("storage", e => {
    if (e.key === "bookmarks") { const v = store.get("bookmarks", []); bms = Array.isArray(v) ? v : []; bmRender(); paintBar(); }
    else if (e.key === "history") { const v = store.get("history", []); hist = Array.isArray(v) ? v : []; }
    else if (e.key === "quick") { const v = store.get("quick", null); if (Array.isArray(v)) { quick = v; startRender(); } }
    else if (e.key === "sessions") { const v = store.get("sessions", []); if (Array.isArray(v)) sessions = v; }
  });
  bmRender();
  const saved = SOLO ? null : store.get("tabs", null);
  let list = saved && Array.isArray(saved.list) ? saved.list.filter(x => x && /^https?:\/\//i.test(x.url)) : [];
  // Jan 1 2027: the pinned cloakz.dev tab is gone, the cloakz button by Home opens the site instead. Taken out once, so you can still pin it yourself.
  if (!SOLO && !store.get("czPinOut", false)) {
    const on = list[saved ? saved.cur : -1], keep = list.filter(x => !((x.pin || x.lock) && /(^|\.)cloakz\.dev$/i.test(lockHost(x.lock || x.url))));
    if (keep.length !== list.length) { list = keep; saved.cur = keep.indexOf(on); store.set("tabs", { list, cur: saved.cur }); }
    store.set("czPinOut", true);
  }
  if (list.length) {
    list.forEach(x => tabs.push({ id: ++seq, url: x.url, title: x.title || "", icon: "", loading: false, audible: false, wv: null, blocked: 0, wcId: 0, zoom: 1, pin: !!x.pin, lock: x.lock || "", g: !x.pin && groups.some(gr => gr.id === x.g) ? x.g : 0 }));
    // locked tabs start on their own site
    tabs.forEach(t => { if (t.lock && !lockHome(t, t.url)) { t.url = t.lock; t.title = ""; } });
    pinTidy();
    if (saved.cur === -1) goHome(); else select(tabs[Math.min(Math.max(0, saved.cur | 0), tabs.length - 1)].id);   // the other tabs load when you open them
  } else goHome();
  // opened from a link in another app (when Blackwall is your default browser)
  // bootFx();   // Dec 3 2026: start-up screen removed
  if (SOLO) newTab(SOLO); else B.startUrl().then(u => { if (u) newTab(u); }).catch(() => {});
  setInterval(() => { if (!document.hidden && now() && now().wv) paintBar(); }, 1500);
})();
