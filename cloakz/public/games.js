// The games launcher. It lists every public repository on the GitHub accounts below, so a new game shows up by itself.
// From each repository: the name, words and picture come from its README (first heading, first paragraph, first picture),
// and the download is the .exe, .msi or .zip on its newest release. No release yet means "Coming soon".
(() => {
  const accounts = ["Cloakedz"];        // more GitHub accounts go here
  const skip = ["Cloakz-Apps"];         // repositories that aren't games
  const pages = { DeathWish: "/deathwish/", DuskWatch: "/duskwatch-playtest/" };   // games with a page on this site; any other uses the website set on its repository
  const fresh = 10 * 60e3, key = "games-1";   // ask GitHub again after ten minutes: it allows each visitor 60 requests an hour

  const shelf = document.querySelector(".shelf"), stage = document.querySelector(".stage"), note = document.querySelector(".launcher-note");
  let games = [], picked;

  // ---- reading GitHub
  const get = async (url, as = "json") => {
    const r = await fetch(url);
    if (r.status === 404) return null;
    if (!r.ok) throw Error(`${r.status} from ${url}`);
    return r[as]();
  };
  const plain = md => new DOMParser().parseFromString(
    md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]+|__/g, ""), "text/html").body.textContent.trim();
  const readReadme = (text, raw) => {
    const md = text.replace(/\r/g, ""), head = md.match(/<h1[^>]*>[\s\S]*?<\/h1>|^# +.+$/im)?.[0] ?? "", body = md.replace(head, "");
    const picture = s => [...s.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img[^>]*?\ssrc=["']([^"']+)/gi)].map(m => m[1] ?? m[2])
      .filter(src => !/badge|shields\.io/i.test(src)).map(src => new URL(src.replace(/^\//, ""), raw).href).find(src => src.startsWith("https://"));
    return {
      name: plain(head.replace(/^# +/, "")) || head.match(/alt=["']([^"']+)|!\[([^\]]+)/)?.slice(1).find(Boolean),
      logo: picture(head), art: picture(body),
      blurb: body.split(/\n\s*\n/).map(b => b.trim()).filter(b => !/^(#|>|\||<|```|[-*+] |\d+\. )/.test(b)).map(plain).find(Boolean),
    };
  };
  const readGame = async repo => {
    const raw = `https://raw.githubusercontent.com/${repo.full_name}/${repo.default_branch}/`;
    const [releases, text] = await Promise.all([get(`https://api.github.com/repos/${repo.full_name}/releases?per_page=5`), get(raw + "README.md", "text")]);
    const file = r => [".exe", ".msi", ".zip"].map(end => r.assets.find(a => a.name.toLowerCase().endsWith(end))).find(Boolean);
    const release = (releases ?? []).find(r => !r.draft && file(r)), readme = readReadme(text ?? "", raw);
    return {
      id: repo.full_name, ...readme,
      name: readme.name || repo.name.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"),
      blurb: readme.blurb || repo.description,
      page: pages[repo.name] || (/^https:\/\//.test(repo.homepage) ? repo.homepage : repo.html_url),
      ...(release && {
        url: file(release).browser_download_url, size: file(release).size, date: release.published_at,
        version: release.name?.match(/v?\d+(\.\d+)+/i)?.[0] ?? release.tag_name,
        news: [...(release.body ?? "").matchAll(/^\s*[-*+] +(.+)$/gm)].map(m => plain(m[1])).slice(0, 4),
      }),
    };
  };
  const readAll = async () => {
    const repos = (await Promise.all(accounts.map(a => get(`https://api.github.com/users/${a}/repos?per_page=100&sort=pushed`)))).flatMap(list => list ?? []);
    const found = await Promise.all(repos.filter(r => !r.fork && !r.archived && !r.name.startsWith(".") && !skip.includes(r.name)).map(readGame));
    return found.filter(g => g.url || g.blurb).sort((a, b) => !!b.url - !!a.url || (b.date ?? "").localeCompare(a.date ?? ""));   // an empty new repository stays hidden
  };

  // ---- drawing. Everything from GitHub goes in as text, never as HTML.
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const image = (src, className = "", alt = "") => src && el("img", { className, alt,
    onload() { this.classList.toggle("wide", this.naturalWidth > this.naturalHeight * 1.3); },   // screenshots fill the stage, logos and characters fit inside it
    onerror() { alt ? this.replaceWith(alt) : this.remove(); }, src });
  const mb = n => n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e7 ? Math.round(n / 1e6) + " MB" : (n / 1e6).toFixed(1) + " MB";
  const draw = () => {
    const g = games.find(x => x.id === picked) ?? games[0];
    if (!g) return;
    const focused = shelf.contains(document.activeElement);
    shelf.replaceChildren(...games.map(x => {
      const b = el("button", { type: "button", onclick() { picked = x.id; draw(); } },
        el("span", { className: "thumb" }, image(x.art || x.logo)),
        el("span", {}, el("b", { textContent: x.name }), el("small", { textContent: x.url ? x.version || "Ready to download" : "Coming soon" })));
      if (x === g) b.setAttribute("aria-current", "true");
      return b;
    }));
    if (focused) shelf.querySelector("[aria-current]").focus();
    const about = [g.version, g.size && mb(g.size), g.date && "Updated " + new Date(g.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })];
    stage.replaceChildren(
      el("div", { className: "art" }, image(g.art, "glow"), image(g.art, "shot")),
      el("div", { className: "info" },
        el("div", {},
          el("h3", {}, image(g.logo, "logo", g.name) || g.name),
          el("p", { textContent: g.blurb ?? "" }),
          el("div", { className: "actions" },
            g.url ? el("a", { className: "get", href: g.url, textContent: "Download for Windows" }) : el("span", { className: "soon", textContent: "Coming soon" }),
            el("a", { className: "more", href: g.page, textContent: "Game page", ariaLabel: g.name + " game page" })),
          el("small", { textContent: about.filter(Boolean).join(" · ") })),
        g.news?.length && el("div", { className: "news" }, el("h4", { textContent: "What’s new" }), el("ul", {}, ...g.news.map(textContent => el("li", { textContent }))))));
  };
  const show = list => { if (JSON.stringify(list) !== JSON.stringify(games)) { games = list; draw(); } };

  // ---- start with the last copy this browser saved (or games.json on a first visit), then bring it up to date
  (async () => {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
    try { show(saved?.games ?? await get("games.json") ?? []); } catch {}
    if (Date.now() - saved?.at < fresh) return;
    try {
      const list = await readAll();
      show(list);
      try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), games: list })); } catch {}
    } catch (e) {
      console.warn("Games launcher:", e.message);
      note.hidden = false;
    }
  })();
})();
