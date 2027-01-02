// Blackwall's ad and tracker filter. Reads the same filter lists other ad blockers use (EasyList for ads,
// EasyPrivacy for trackers): rules that stop requests, and rules that hide leftover ad boxes on the page.
// The lists are downloaded to your data folder and refreshed every few days. Nothing about your browsing is sent anywhere.
"use strict";
const fs = require("fs"), path = require("path");

const LISTS = [
  { id: "easylist", tracker: false, urls: ["https://easylist.to/easylist/easylist.txt", "https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt"] },
  { id: "easyprivacy", tracker: true, urls: ["https://easylist.to/easylist/easyprivacy.txt", "https://raw.githubusercontent.com/easylist/easylist/gh-pages/easyprivacy.txt"] }
];
const REFRESH_MS = 4 * 864e5;

// filter-list type names -> the names Electron gives requests
const TYPES = { script: "script", image: "image", stylesheet: "stylesheet", css: "stylesheet", xmlhttprequest: "xhr", xhr: "xhr", subdocument: "subFrame", frame: "subFrame", object: "object",
  media: "media", font: "font", websocket: "webSocket", ping: "ping", beacon: "ping", other: "other" };
// options that change what a rule does in ways this engine doesn't do: such a rule is left out rather than applied wrongly
const UNSUPPORTED = /^(csp|removeparam|queryprune|denyallow|to|header|method|permissions|replace|cookie|urltransform|uritransform|ipaddress|strict1p|strict3p|redirect-rule|empty|mp4|inline-script|inline-font|webrtc|popunder|cname|urlskip)$/;
const TOKEN_RX = /[a-z0-9%]+/g;
const BAD_TOKENS = new Set(["http", "https", "www", "com", "net", "org", "js", "css", "html", "htm", "php", "png", "jpg", "jpeg", "gif", "svg", "json", "img", "images", "image", "static", "assets", "cdn", "api", "v1", "v2", "src", "id", "min", "index", "content", "media", "data", "files", "web", "app", "en", "us"]);
// selectors only other ad blockers understand: left out, since one bad selector would switch off the whole rule it sits in
const BAD_SELECTOR = /:-abp-|:has-text\(|:contains\(|:matches-css|:xpath\(|:upward\(|:remove\(|:style\(|:min-text-length|:matches-path|:watch-attr|:nth-ancestor|:matches-attr|:matches-media|:others\(|\+js\(|[{}]|^\s*$/;
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "or", "ne", "go", "mil", "ltd", "plc", "me", "nom", "sch", "gob", "nic"]);

// "news.bbc.co.uk" -> "bbc.co.uk": the part that says who owns the site (close enough without the full public-suffix list)
function siteOfHost(h) {
  if (!h || /^[\d.]+$/.test(h) || h.includes(":")) return h || "";
  const p = h.split("."); if (p.length <= 2) return h;
  const two = p.slice(-2).join(".");
  return (p[p.length - 1].length === 2 && SECOND_LEVEL.has(p[p.length - 2])) ? p.slice(-3).join(".") : two;
}
const hostOfUrl = u => { const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?(\[[^\]]+\]|[^/?#:]*)/i.exec(u); return m ? m[1].toLowerCase() : ""; };
const under = (host, d) => host === d || (host.length > d.length && host.endsWith(d) && host[host.length - d.length - 1] === ".");

function compile(p, matchCase) {
  let s = p, pre = "", post = "";
  if (s.startsWith("||")) { pre = "^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?"; s = s.slice(2); }
  else if (s.startsWith("|")) { pre = "^"; s = s.slice(1); }
  if (s.endsWith("|")) { post = "$"; s = s.slice(0, -1); }
  const body = s.replace(/[.+?${}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*").replace(/\^/g, "(?:[^\\w\\-.%]|$)");
  return new RegExp(pre + body + post, matchCase ? "" : "i");
}

class Index {
  // most rules are just "this server", optionally "when another site loads it": those are kept as bare names in sets
  // (p = any page, p3 = other sites only; the T ones are trackers), which takes a fraction of the memory
  constructor() { this.p = new Set(); this.pT = new Set(); this.p3 = new Set(); this.p3T = new Set(); this.host = new Map(); this.dom = new Map(); this.tok = new Map(); this.gen = []; this.n = 0; }
  add(r) {
    this.n++;
    if (r.hostKey) {
      if (r.hostOnly && !r.types && !r.notTypes && r.party !== -1 && !r.inc && !r.exc && !r.important) { (r.party ? (r.tracker ? this.p3T : this.p3) : (r.tracker ? this.pT : this.p)).add(r.hostKey); return; }
      push(this.host, r.hostKey, r); return;
    }
    if (r.inc && !r.token) { for (const d of r.inc) push(this.dom, d, r); return; }
    if (r.token) { push(this.tok, r.token, r); return; }
    this.gen.push(r);
  }
  // first rule that matches, or null
  find(url, lower, host, type, pageHost, third, tokens) {
    for (let h = host; h; h = h.includes(".") ? h.slice(h.indexOf(".") + 1) : "") {
      if (this.p.has(h)) return PLAIN; if (this.pT.has(h)) return PLAIN_T;
      if (third) { if (this.p3.has(h)) return PLAIN; if (this.p3T.has(h)) return PLAIN_T; }
      const l = this.host.get(h); if (l) for (const r of l) if (test(r, url, lower, type, pageHost, third)) return r;
      if (!h.includes(".")) break;
    }
    if (this.dom.size && pageHost) for (let h = pageHost; h; h = h.includes(".") ? h.slice(h.indexOf(".") + 1) : "") {
      const l = this.dom.get(h); if (l) for (const r of l) if (test(r, url, lower, type, pageHost, third)) return r;
      if (!h.includes(".")) break;
    }
    for (const t of tokens) { const l = this.tok.get(t); if (l) for (const r of l) if (test(r, url, lower, type, pageHost, third)) return r; }
    for (const r of this.gen) if (test(r, url, lower, type, pageHost, third)) return r;
    return null;
  }
}
const PLAIN = { tracker: false, important: false }, PLAIN_T = { tracker: true, important: false };
function push(m, k, v) { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); }
function test(r, url, lower, type, pageHost, third) {
  if (r.types && !r.types.has(type)) return false;
  if (r.notTypes && r.notTypes.has(type)) return false;
  if (r.party === 1 && !third) return false;
  if (r.party === -1 && third) return false;
  if (r.exc) for (const d of r.exc) if (under(pageHost, d)) return false;
  if (r.inc) { let ok = false; for (const d of r.inc) if (under(pageHost, d)) { ok = true; break; } if (!ok) return false; }
  if (r.hostOnly) return true;
  if (r.lit && !lower.includes(r.lit)) return false;
  if (r.re === undefined) { try { r.re = r.rx ? new RegExp(r.rx, r.matchCase ? "" : "i") : compile(r.pat, r.matchCase); } catch { r.re = null; } }
  return !!r.re && r.re.test(url);
}

function pickToken(pat) {
  let s = pat, startOk = false, endOk = false;
  if (s.startsWith("||")) { s = s.slice(2); startOk = true; } else if (s.startsWith("|")) { s = s.slice(1); startOk = true; }
  if (s.endsWith("|")) { s = s.slice(0, -1); endOk = true; }
  s = s.toLowerCase();
  let best = "", m; TOKEN_RX.lastIndex = 0;
  while ((m = TOKEN_RX.exec(s))) {
    const a = m.index, b = a + m[0].length;
    const left = a === 0 ? startOk : s[a - 1] !== "*";
    const right = b === s.length ? endOk : s[b] !== "*";
    if (left && right && m[0].length > best.length && m[0].length >= 2 && !BAD_TOKENS.has(m[0])) best = m[0];
  }
  return best;
}
function longestLiteral(pat) {
  let best = ""; for (const part of pat.replace(/^\|\|?/, "").replace(/\|$/, "").split(/[*^]/)) if (part.length > best.length) best = part;
  return best.length >= 3 ? best.toLowerCase() : "";
}

class Engine {
  constructor() { this.reset(); }
  reset() {
    this.block = new Index(); this.allow = new Index();
    this.generic = []; this.genericCss = null; this.spec = new Map(); this.unhide = new Map();
    this.pageAllow = new Map();   // host -> "doc" (no blocking or hiding), "hide" (no hiding), "ghide" (no generic hiding)
    this.rules = 0; this.hiders = 0; this.loadedAt = 0; this.lists = {};
  }
  // one filter list in; tracker marks its rules as trackers (for the shield's counts)
  addList(text, tracker) {
    const lines = String(text).split(/\r?\n/), bad = new Set();
    for (const l of lines) if (l.endsWith("badfilter")) { const t = l.replace(/[$,]badfilter$/, ""); if (t !== l) bad.add(t); }
    for (let line of lines) {
      line = line.trim();
      if (!line || line[0] === "!" || line[0] === "[" || bad.has(line) || line.endsWith("badfilter")) continue;
      const c = /^([^#\s]*)#(@?)([?$%]?)#(.+)$/.exec(line);
      if (c && /^[a-z0-9.,~*_-]*$/i.test(c[1])) { if (!c[3]) this.addHider(c[1], !!c[2], c[4]); continue; }
      this.addNet(line, tracker);
    }
    this.genericCss = null;
  }
  addHider(domains, isException, sel) {
    if (BAD_SELECTOR.test(sel)) return;
    const ds = domains ? domains.toLowerCase().split(",").filter(Boolean) : [];
    const inc = ds.filter(d => d[0] !== "~" && !d.includes("*")), exc = ds.filter(d => d[0] === "~").map(d => d.slice(1));
    if (isException) { for (const d of inc) addSet(this.unhide, d, sel); return; }
    if (ds.length && !inc.length && !exc.length) return;          // only wildcard domains: not supported
    if (inc.length) for (const d of inc) push(this.spec, d, sel); else this.generic.push(sel);
    for (const d of exc) addSet(this.unhide, d, sel);
    this.hiders++;
  }
  addNet(line, tracker) {
    let s = line, exception = false;
    if (s.startsWith("@@")) { exception = true; s = s.slice(2); }
    let pat = s, opts = "", rx = null;
    const rm = /^\/(.+)\/(?:\$(.*))?$/.exec(s);
    if (rm && !/^\/[\w\-./]*\/$/.test(s)) { rx = rm[1]; opts = rm[2] || ""; pat = ""; }   // a /regular expression/ rule (a plain /path/ isn't one)
    else { const i = s.lastIndexOf("$"); if (i >= 0 && /^~?[a-z0-9-]+(=|,|$)/i.test(s.slice(i + 1))) { pat = s.slice(0, i); opts = s.slice(i + 1); } }
    if (!rx && (!pat || pat === "*" || pat === "||" || pat.length < 3)) { if (!opts) return; }
    const r = { pat, tracker, important: false };
    if (rx) r.rx = rx;
    let pageKind = "", popupOnly = false, sawType = false;
    if (opts) for (let o of opts.split(",")) {
      o = o.trim(); if (!o) continue;
      let neg = false; if (o[0] === "~") { neg = true; o = o.slice(1); }
      const eq = o.indexOf("="), name = (eq < 0 ? o : o.slice(0, eq)).toLowerCase(), val = eq < 0 ? "" : o.slice(eq + 1);
      if (name === "third-party" || name === "3p") r.party = neg ? -1 : 1;
      else if (name === "first-party" || name === "1p") r.party = neg ? 1 : -1;
      else if (name === "domain" || name === "from") {
        for (let d of val.toLowerCase().split("|")) { if (!d || d.includes("*") || d.includes("/")) { if (d && d[0] !== "~") return; continue; } if (d[0] === "~") (r.exc || (r.exc = [])).push(d.slice(1)); else (r.inc || (r.inc = [])).push(d); }
      }
      else if (TYPES[name]) { sawType = true; const t = TYPES[name]; if (neg) (r.notTypes || (r.notTypes = new Set())).add(t); else (r.types || (r.types = new Set())).add(t); }
      else if (name === "all") { /* every type */ }
      else if (name === "match-case") r.matchCase = true;
      else if (name === "important") r.important = true;
      else if (name === "popup") { if (!sawType && !r.types) popupOnly = true; }
      else if (name === "document" || name === "doc") { if (exception) pageKind = "doc"; else return; }
      else if (name === "elemhide" || name === "ehide") { if (exception) pageKind = pageKind || "hide"; else return; }
      else if (name === "generichide" || name === "ghide") { if (exception) pageKind = pageKind || "ghide"; else return; }
      else if (name === "specifichide" || name === "shide" || name === "genericblock") { if (exception) return; return; }
      else if (name === "redirect" || name === "rewrite") { if (exception) return; /* blocking is the closest thing to "send it nowhere" */ }
      else if (name === "object-subrequest" || name === "xbl" || name === "dtd" || name === "background") return;
      else if (UNSUPPORTED.test(name)) return;
      else return;   // an option this engine has never heard of
    }
    if (pageKind) {   // "leave this whole site alone" rules: @@||site.com^$document and friends
      const m = /^\|\|([a-z0-9.-]+)\^?$/i.exec(pat);
      const hosts = m ? [m[1].toLowerCase()] : (!pat || pat === "*") && r.inc ? r.inc : null;
      if (hosts) for (const h of hosts) { const cur = this.pageAllow.get(h); if (pageKind === "doc" || !cur || (cur === "ghide" && pageKind === "hide")) this.pageAllow.set(h, cur === "doc" ? "doc" : pageKind); }
      return;
    }
    if (popupOnly && !r.types) return;
    if (!rx) {
      const m = /^\|\|([a-z0-9][a-z0-9.-]*\.[a-z0-9-]+)(.*)$/i.exec(pat);
      if (m && (m[2] === "^" || m[2] === "/" || m[2] === "^*" || m[2] === "^|")) { r.hostKey = m[1].toLowerCase(); r.hostOnly = true; }
      else if (m && /^[\^/:?]/.test(m[2]) && !m[1].endsWith(".")) r.hostKey = m[1].toLowerCase();
      else r.token = pickToken(pat);
      r.lit = r.hostOnly ? "" : longestLiteral(pat);
      if (!r.hostKey && !r.token && !r.lit && !r.inc) return;   // would match nearly everything, or nothing we can check quickly
    } else if (!r.inc && rx.length < 8) return;
    (exception ? this.allow : this.block).add(r);
    this.rules++;
  }
  // should this request be stopped? -> null (let it through) or { tracker }
  match(url, type, pageHost) {
    if (!this.rules) return null;
    const host = hostOfUrl(url); if (!host) return null;
    pageHost = (pageHost || "").toLowerCase();
    const kind = pageHost ? this.pageKind(pageHost) : "";
    if (kind === "doc") return null;
    const third = pageHost ? siteOfHost(host) !== siteOfHost(pageHost) : true;
    const lower = url.length > 2000 ? url.slice(0, 2000).toLowerCase() : url.toLowerCase();
    const u = url.length > 2000 ? url.slice(0, 2000) : url;
    const tokens = new Set(lower.match(TOKEN_RX) || []);
    const hit = this.block.find(u, lower, host, type, pageHost, third, tokens);
    if (!hit) return null;
    if (!hit.important && this.allow.find(u, lower, host, type, pageHost, third, tokens)) return null;
    return { tracker: !!hit.tracker };
  }
  // does a filter list say this request must be let through on this page? (Dec 6 2026: Blackwall's own blocked-servers
  // list is checked before the lists, and it blocked Google's ad library that Crunchyroll's player needs, which the
  // lists themselves allow there; without it the player stops with "Not Available, KAT-6005")
  allowed(url, type, pageHost) {
    if (!this.rules) return false;
    const host = hostOfUrl(url); if (!host) return false;
    pageHost = (pageHost || "").toLowerCase();
    if (pageHost && this.pageKind(pageHost) === "doc") return true;
    const third = pageHost ? siteOfHost(host) !== siteOfHost(pageHost) : true;
    const lower = url.length > 2000 ? url.slice(0, 2000).toLowerCase() : url.toLowerCase();
    const u = url.length > 2000 ? url.slice(0, 2000) : url;
    return !!this.allow.find(u, lower, host, type, pageHost, third, new Set(lower.match(TOKEN_RX) || []));
  }
  pageKind(pageHost) {
    for (let h = pageHost; h; h = h.includes(".") ? h.slice(h.indexOf(".") + 1) : "") { const k = this.pageAllow.get(h); if (k) return k; if (!h.includes(".")) break; }
    return "";
  }
  // the CSS that hides ad boxes on a page of this host ("" when there's nothing to hide)
  cssFor(pageHost) {
    pageHost = (pageHost || "").toLowerCase();
    if (!this.hiders || !pageHost) return "";
    const kind = this.pageKind(pageHost);
    if (kind === "doc" || kind === "hide") return "";
    const chain = []; for (let h = pageHost; h; h = h.includes(".") ? h.slice(h.indexOf(".") + 1) : "") { chain.push(h); if (!h.includes(".")) break; }
    let not = null; for (const h of chain) { const s = this.unhide.get(h); if (s) { not = not || new Set(); for (const x of s) not.add(x); } }
    let css = "";
    if (kind !== "ghide") {
      if (!not) { if (this.genericCss == null) this.genericCss = toCss(this.generic); css = this.genericCss; }
      else css = toCss(this.generic.filter(s => !not.has(s)));
    }
    const mine = []; for (const h of chain) { const l = this.spec.get(h); if (l) for (const s of l) if (!not || !not.has(s)) mine.push(s); }
    return css + toCss(mine);
  }
  info() { return { rules: this.rules, hiders: this.hiders, loadedAt: this.loadedAt, lists: this.lists }; }

  // Load the saved lists, then fetch fresh copies when they're more than a few days old. fetchText(url) -> Promise<string>.
  async load(dir, fetchText, onChange) {
    const file = l => path.join(dir, "filters-" + l.id + ".txt");
    const build = () => {
      this.reset();
      for (const l of LISTS) { try { const t = fs.readFileSync(file(l), "utf8"); if (t.length > 5000) { this.addList(t, l.tracker); this.lists[l.id] = fs.statSync(file(l)).mtimeMs; } } catch {} }
      this.loadedAt = Date.now(); if (onChange) try { onChange(this.info()); } catch {}
    };
    build();
    let fresh = false;
    for (const l of LISTS) {
      let age = Infinity; try { age = Date.now() - fs.statSync(file(l)).mtimeMs; } catch {}
      if (age < REFRESH_MS) continue;
      for (const u of l.urls) {
        try {
          const t = await fetchText(u);
          if (typeof t === "string" && t.length > 50000 && /^\s*\[Adblock/i.test(t)) { fs.writeFileSync(file(l) + ".tmp", t); fs.renameSync(file(l) + ".tmp", file(l)); fresh = true; break; }
        } catch {}
      }
    }
    if (fresh) build();
    return this.info();
  }
}
function addSet(m, k, v) { const s = m.get(k); if (s) s.add(v); else m.set(k, new Set([v])); }
// selectors -> CSS, in small groups so a selector Chrome dislikes only takes its own group down with it
function toCss(sels) {
  let out = "";
  for (let i = 0; i < sels.length; i += 40) out += sels.slice(i, i + 40).join(",") + "{display:none!important}\n";
  return out;
}

// YouTube's adverts come inside the same answers as the video, so no server can be blocked. This runs in YouTube's
// pages before their own code: it drops the advert entries from those answers, and as a fallback skips an advert
// that still starts. Off when the shield is off for youtube.com.
const YT_ADS = `(() => {
  if (!/(^|\\.)youtube(-nocookie)?\\.com$/.test(location.hostname) || window.__bwYtAds) return;
  try { Object.defineProperty(window, "__bwYtAds", { value: 1 }); } catch (e) { return; }
  const KEYS = ["adPlacements", "adSlots", "playerAds", "adBreakHeartbeatParams"];
  const strip = o => { for (const k of KEYS) if (k in o) delete o[k]; };
  const prune = o => { try { if (o && typeof o === "object") { strip(o); const p = o.playerResponse; if (p && typeof p === "object") strip(p); } } catch (e) {} return o; };
  try { JSON.parse = new Proxy(JSON.parse, { apply(t, th, a) { return prune(Reflect.apply(t, th, a)); } }); } catch (e) {}
  try { Response.prototype.json = new Proxy(Response.prototype.json, { apply(t, th, a) { return Reflect.apply(t, th, a).then(prune); } }); } catch (e) {}
  try { let init = window.ytInitialPlayerResponse; Object.defineProperty(window, "ytInitialPlayerResponse", { configurable: true, get() { return init; }, set(v) { init = prune(v); } }); } catch (e) {}
  setInterval(() => {
    try {
      const p = document.querySelector(".html5-video-player.ad-showing"); if (!p) return;
      const b = p.querySelector(".ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern"); if (b) b.click();
      const v = p.querySelector("video"); if (v && isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) v.currentTime = v.duration;
    } catch (e) {}
  }, 400);
})()`;


// Twitch adverts are spliced into the video stream itself, so filter lists can't stop them.
// twWorker runs inside Twitch's video player (a background worker): when a stream's playlist is carrying an advert,
// it asks Twitch for the same stream as a different player type (embedded, pop-out…), which usually comes without the
// advert, and plays that instead. If none is clean, the advert pieces are cut out (the picture waits instead of an ad).
function twWorker() {
  if (self.__bwTw) return; self.__bwTw = 1;
  const realFetch = self.fetch.bind(self);
  const CID = "kimne78kx3ncx6brgo4mv6wki5h1ko";
  const Q = "query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, $vodID: ID!, $isVod: Boolean!, $playerType: String!, $platform: String!) { streamPlaybackAccessToken(channelName: $login, params: {platform: $platform, playerBackend: \"mediaplayer\", playerType: $playerType}) @include(if: $isLive) { value signature __typename } videoPlaybackAccessToken(id: $vodID, params: {platform: $platform, playerBackend: \"mediaplayer\", playerType: $playerType}) @include(if: $isVod) { value signature __typename } }";
  const variants = new Map(), chanOf = new Map(), backups = new Map();
  // only Twitch's own advert markers count: guessing from segment titles flagged normal streams and broke them
  const isAd = t => /stitched-ad|X-TV-TWITCH-AD/i.test(t);
  const abs = (u, base) => { try { return new URL(u, base).href; } catch (e) { return u; } };
  function parseMaster(text, base) {
    const out = [], L = String(text || "").split(/\r?\n/);
    for (let i = 0; i < L.length; i++) {
      if (!/^#EXT-X-STREAM-INF:/.test(L[i])) continue;
      const res = (L[i].match(/RESOLUTION=(\d+x\d+)/) || [])[1] || "", fr = (L[i].match(/FRAME-RATE=([\d.]+)/) || [])[1] || "";
      let j = i + 1; while (j < L.length && (!L[j] || L[j][0] === "#")) j++;
      if (j < L.length) out.push({ url: abs(L[j].trim(), base), res, fr });
    }
    return out;
  }
  // the advert pieces cut out: segments that aren't the live stream, advert markers and the advert pre-load hint
  function strip(text) {
    const L = String(text).split(/\r?\n/), out = [];
    for (let i = 0; i < L.length; i++) {
      const l = L[i];
      if (/^#EXTINF:[\d.]+,/.test(l) && !/^#EXTINF:[\d.]+,live/.test(l)) { i++; continue; }
      if (/^#EXT-X-DATERANGE:.*(stitched-ad|TWITCH-AD)/i.test(l)) continue;
      if (/^#EXT-X-TWITCH-PREFETCH:/.test(l)) continue;
      out.push(l);
    }
    return out.join("\n");
  }
  // Dec 4 2026 (buffering): every network wait has a time limit, the backup is looked up once per advert break
  // (all player types at once, not one after another), and the playlist never waits more than ~2.5 s for it.
  const timed = (u, o, ms) => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms); return realFetch(u, Object.assign({}, o, { signal: ac.signal })).finally(() => clearTimeout(t)); };
  async function token(ch, type) {
    const body = { operationName: "PlaybackAccessToken_Template", query: Q, variables: { isLive: true, login: ch, isVod: false, vodID: "", playerType: type, platform: type === "autoplay" ? "android" : "web" } };
    const r = await timed("https://gql.twitch.tv/gql", { method: "POST", headers: { "Client-ID": CID, "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(body) }, 3000);
    const j = await r.json(); const t = j && j.data && j.data.streamPlaybackAccessToken;
    return t && t.value ? t : null;
  }
  const getText = (u, ms) => timed(u, {}, ms || 3000).then(r => r.ok ? r.text() : "").catch(() => "");
  async function masterFor(ch, type) {
    const t = await token(ch, type).catch(() => null); if (!t) return [];
    const u = "https://usher.ttvnw.net/api/channel/hls/" + encodeURIComponent(ch) + ".m3u8?allow_source=true&fast_bread=true&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=true&supported_codecs=avc1&cdm=wv&p=" + Math.floor(Math.random() * 1e7) + "&sig=" + encodeURIComponent(t.signature) + "&token=" + encodeURIComponent(t.value);
    return parseMaster(await getText(u), u);
  }
  const ht = v => parseInt(String(v.res).split("x")[1] || 0, 10);
  async function findBackup(ch, want) {
    const TYPES = ["embed", "autoplay", "popout", "picture-by-picture"];   // embed came back clean at every quality
    const masters = await Promise.all(TYPES.map(type => masterFor(ch, type).catch(() => [])));
    for (const vs of masters) {
      if (!vs.length) continue;
      // the same quality first; if that carries the advert too, the next best quality without it (lower beats an advert)
      const same = (want && want.res && vs.find(v => v.res === want.res)) || vs[0];
      const order = [same, ...vs.filter(v => v !== same).sort((a, b) => ht(b) - ht(a))].slice(0, 4);
      const texts = await Promise.all(order.map(v => getText(v.url)));
      for (let k = 0; k < order.length; k++) if (texts[k] && !isAd(texts[k]) && /#EXTINF:/.test(texts[k])) return { url: order[k].url, text: texts[k] };
    }
    return null;
  }
  // one lookup per channel+quality at a time, kept for the whole advert break (and 2 min after, for the next one)
  function backupFor(ch, want) {
    const key = ch + "|" + ((want && want.res) || "");
    let b = backups.get(key);
    if (b && (b.busy || (b.url && Date.now() - b.at < 120000) || (!b.url && Date.now() - b.at < 8000))) return b;
    b = { busy: true, at: Date.now(), url: "" };
    b.p = findBackup(ch, want).catch(() => null).then(r => { b.busy = false; b.at = Date.now(); if (r) { b.url = r.url; b.first = r.text; } return b; });
    backups.set(key, b);
    return b;
  }
  const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
  const tell = on => { try { self.postMessage({ bwTwAd: on }); } catch (e) {} };
  let adOn = false, lastCh = "";
  self.fetch = function (input, init) {
    // Pass through non-playlist requests once, including POSTs, aborts and failures.
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = (init && init.method) || (input && input.method) || "GET";
    if (method !== "GET" || !/\.m3u8(?:[?#]|$)/i.test(url)) return realFetch(input, init);
    return hooked(input, init, url);
  };
  async function hooked(input, init, url) {
    if (/usher\.ttvnw\.net\/api\/(v\d+\/)?channel\/hls\//i.test(url)) {   // Twitch also asks at /api/v2/channel/hls/ now
      const r = await realFetch(input, init);
      const ch = ((url.match(/\/hls\/([^/.?]+)\.m3u8/i) || [])[1] || "").toLowerCase();
      if (ch) lastCh = ch;
      try { const txt = await r.clone().text(); parseMaster(txt, url).forEach(v => { variants.set(v.url, v); if (ch) chanOf.set(v.url, ch); }); } catch (e) {}
      return r;
    }
    if (/\.m3u8(\?|$)/i.test(url) && !/usher\.ttvnw/i.test(url)) {
      const r = await realFetch(input, init);
      let txt = null; try { txt = await r.clone().text(); } catch (e) {}
      if (txt == null || !isAd(txt)) { if (adOn) { adOn = false; tell(false); } return r; }
      if (!adOn) { adOn = true; tell(true); }
      let out = "";
      const ch = chanOf.get(url) || lastCh;
      if (ch) {
        const b = backupFor(ch, variants.get(url));
        if (b.busy) await wait(b.p, 2500);                     // not ready in time: play the cut-down playlist this once
        if (b.url) {
          let bt = b.first || ""; b.first = "";
          if (!bt) bt = await getText(b.url, 2500);
          if (bt && !isAd(bt) && /#EXTINF:/.test(bt)) out = bt;
          else if (bt && isAd(bt)) { b.url = ""; b.at = 0; }   // the backup got the advert too: look again next time
        }
      }
      if (!out) { const st = strip(txt); if (/#EXTINF:/.test(st)) out = st; }
      if (!out) return r;   // nothing safe to play instead: leave the stream alone (the page covers the advert)
      return new Response(out, { status: 200, headers: { "Content-Type": "application/vnd.apple.mpegurl" } });
    }
    return realFetch(input, init);
  }
}
// Keep Twitch's own Worker constructor, blob URLs and module loading intact.
// Only inject playback code into a clearly identified video worker.
function isTwitchPlayerWorker(target) {
  if (!target || target.type !== "worker") return false;
  try {
    // Twitch starts its player from a small blob on its own page: without this one the ad-free stream never gets swapped in
    if (/^blob:https:\/\/([^/]*\.)?twitch\.tv\//i.test(target.url)) return true;
    const u = new URL(target.url);
    return u.protocol === "https:" && /(^|\.)(twitch\.tv|twitchcdn\.net|ttvnw\.net|jtvnw\.net)$/i.test(u.hostname)
      && /^(?:amazon-ivs-wasmworker|(?:video|player|mediaplayer)[-_]worker)(?:[.-][\w-]+)*\.(?:m?js)$/i.test(u.pathname.split("/").pop());
  } catch { return false; }
}
// Runs in an isolated world. Scope each cover and its audio state to one player.
function twPage() {
  if (!/(^|\.)twitch\.tv$/i.test(location.hostname)) return;
  if (window.__bwTwPage) { window.__bwTwPage.refresh(); return; }
  const players = '[data-a-target="video-player"],[data-testid="video-player"],.video-player';
  const labels = [
    '[data-a-target="video-ad-label"]', '[data-a-target="video-ad-countdown"]',
    '[data-a-target="video-ad-pod-countdown"]', '[data-test-selector="ad-banner-default-text"]',
    '[data-test-selector="ad-countdown"]', '[data-test-selector="video-ad-label"]',
    '[data-test-selector="ad-pod-countdown"]', '[data-testid="ad-countdown"]',
    '[data-a-target="video-ad-info"]', '.ad-showing'
  ].join(",");
  const adText = /\b(?:taking an ad break|commercial break in progress|ad break in progress|(?:ad|advertisement)(?:\s+\d+\s+of\s+\d+)?\s*[\(·-]?\s*\d{1,2}:\d{2}|ad\s+\d+\s+of\s+\d+)\b/i;
  const active = new Map(), observed = new Map();
  const shown = el => {
    if (!el.getClientRects().length || el.closest('[hidden],[aria-hidden="true"]')) return false;
    const st = getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0";
  };
  function release(v) {
    const s = active.get(v);
    if (!s) return;
    active.delete(v);
    v.removeEventListener("volumechange", s.mute);
    s.cover.remove();
    if (s.positioned && s.box.style.position === "relative") s.box.style.position = s.position;
    if (v.muted !== s.muted) v.muted = s.muted;
  }
  function hide(v) {
    const box = v.parentElement;
    if (!box) return;
    if (active.has(v) && active.get(v).box !== box) release(v);
    let s = active.get(v);
    if (!s) {
      const cover = document.createElement("div");
      cover.dataset.bwAdCover = "true";
      cover.textContent = "BLACKWALL  //  STREAM RESUMES SHORTLY";
      cover.style.cssText = "position:absolute;inset:0;z-index:10;display:grid;place-items:center;text-align:center;background:#08080d;color:#ff596b;font:700 13px/1.5 Consolas,monospace;letter-spacing:.13em;pointer-events:none";
      const mute = () => { if (active.has(v) && !v.muted) v.muted = true; };
      s = { muted:v.muted, box, cover, mute, positioned:getComputedStyle(box).position === "static", position:box.style.position };
      active.set(v,s);
      if (s.positioned) box.style.position = "relative";
      v.addEventListener("volumechange",mute);
    }
    s.mute();
    if (s.cover.parentNode !== box) box.append(s.cover);
  }
  let queued = 0;
  const schedule = () => { if (!queued) queued = setTimeout(scan,40); };
  function scan() {
    clearTimeout(queued); queued = 0;
    const current = new Set(), ads = new Set();
    for (const v of document.querySelectorAll("video")) {
      const player = v.closest(players) || v.closest(".video-player__container");
      if (player) current.add(player);
    }
    for (const [player, observer] of observed) {
      if (!current.has(player)) { observer.disconnect(); observed.delete(player); }
    }
    for (const player of current) {
      if (!observed.has(player)) {
        const observer = new MutationObserver(schedule);
        observer.observe(player, {subtree:true,childList:true,characterData:true,attributes:true,
          attributeFilter:["hidden","aria-hidden","data-a-target","data-test-selector","data-testid"]});
        observed.set(player,observer);
      }
      const playingAd = Array.from(player.querySelectorAll(labels)).some(shown)
        || player.classList.contains("ad-showing") || adText.test(player.innerText || "");
      if (!playingAd) continue;
      for (const v of player.querySelectorAll("video")) {
        if ((v.closest(players) || v.closest(".video-player__container")) === player && (shown(v) || !v.paused)) ads.add(v);
      }
    }
    for (const v of active.keys()) if (!ads.has(v)) release(v);
    for (const v of ads) hide(v);
  }
  // Swapping to the ad-free stream and back can leave the player stuck: it buffers, or stops until you press play
  // (Dec 28 2026). This presses Twitch's own play button for you. A pause you made yourself is always left alone.
  const main = '[data-a-target="player-play-pause-button"]', stuck = new Map(); let touched = 0;
  const touch = () => { touched = Date.now(); };
  const say = m => { try { console.debug("[blackwall-twitch] " + m); } catch (e) {} };
  let adWas = false;
  function unstick() {
    const now = Date.now(), ad = active.size > 0;
    if (ad !== adWas) { adWas = ad; say(ad ? "ad on screen" : "ad over"); }
    for (const player of observed.keys()) {
      const v = [...player.querySelectorAll("video")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; if (!v) continue;
      let s = stuck.get(v); if (!s) { for (const k of stuck.keys()) if (!k.isConnected) stuck.delete(k); stuck.set(v, s = { at: v.currentTime, moved: now, played: 0, stall: 0, presses: [], mine: false }); }
      if (v.currentTime !== s.at) { s.at = v.currentTime; s.moved = now; if (!v.paused) { s.played++; s.mine = false; } continue; }
      if (v.paused && !s.mine && now - touched < 3000 && now - s.moved < 3500) { s.mine = true; say("paused by you"); }
      if (s.mine || s.played < 5 || v.ended || document.visibilityState === "hidden" && v.paused) continue;   // not playing yet, or you paused it
      const still = now - s.moved; if (still < 4000) continue;
      if (!v.paused && !s.stall) { s.stall = now; say("stuck, buffering"); }
      if (v.paused && !s.stall) { if (v.readyState >= 3) continue; s.stall = now; say("stopped by itself"); }   // paused with video ready: something meant to pause it
      s.presses = s.presses.filter(x => now - x < 120000);
      if (s.presses.length >= 5 || now - (s.presses[s.presses.length - 1] || 0) < 7000 || now - touched < 1500) continue;
      const b = player.querySelector(main); s.presses.push(now); say("pressing play (" + s.presses.length + ")");
      if (v.paused) b ? b.click() : v.play().catch(() => {});
      else if (b) { b.click(); setTimeout(() => { if (v.paused) b.click(); }, 400); }
      else { v.pause(); v.play().catch(() => {}); }
    }
    for (const s of stuck.values()) if (s.stall && now - s.moved < 1500) { say("playing again after " + Math.round((now - s.stall) / 1000) + " s"); s.stall = 0; }
  }
  document.addEventListener("pointerdown", touch, true); document.addEventListener("keydown", touch, true);
  const unstickTimer = setInterval(unstick, 1000);
  // Re-discover players after SPA navigation, fullscreen and player replacement.
  const timer = setInterval(scan,700);
  const events = ["playing","loadedmetadata","emptied","fullscreenchange","visibilitychange"];
  events.forEach(name => document.addEventListener(name,schedule,true));
  window.__bwTwPage = {refresh:scan, stop() {
    events.forEach(name => document.removeEventListener(name,schedule,true));
    clearInterval(timer); clearInterval(unstickTimer); clearTimeout(queued);
    document.removeEventListener("pointerdown", touch, true); document.removeEventListener("keydown", touch, true);
    for (const observer of observed.values()) observer.disconnect();
    observed.clear();
    for (const v of active.keys()) release(v);
    delete window.__bwTwPage;
  }};
  scan();
}


const TW_WORKER = "(" + twWorker.toString() + ")();";
const TW_ADS = "(" + twPage.toString() + ")();";

module.exports = { Engine, siteOfHost, hostOfUrl, LISTS, YT_ADS, TW_ADS, TW_WORKER, isTwitchPlayerWorker };
