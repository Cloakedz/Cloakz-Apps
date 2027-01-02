// Games and Apps tabs: click (or use the arrow keys) to slide the other one in.
(() => {
  const tabs = [...document.querySelectorAll('.tabs [role="tab"]')], line = document.querySelector(".tab-line");
  const panes = document.querySelector(".panes"), track = panes.querySelector(".track"), panels = [...track.children];
  let current = 0;
  const show = (i, focus) => {
    current = i;
    tabs.forEach((t, n) => { t.setAttribute("aria-selected", n === i); t.tabIndex = n === i ? 0 : -1; });
    panels.forEach((p, n) => { p.inert = n !== i; });
    track.style.transform = `translateX(${-100 * i}%)`;
    panes.style.height = panels[i].offsetHeight + "px";
    line.style.width = tabs[i].offsetWidth + "px";
    line.style.transform = `translateX(${tabs[i].offsetLeft}px)`;
    if (focus) tabs[i].focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => show(i));
    t.addEventListener("keydown", e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); show((i + d + tabs.length) % tabs.length, true); }
    });
  });
  const again = () => show(current);
  addEventListener("resize", again); document.fonts?.ready.then(again);
  const grown = new ResizeObserver(again); panels.forEach(p => grown.observe(p));   // the games launcher changes height as it fills in
  show(0);
})();
