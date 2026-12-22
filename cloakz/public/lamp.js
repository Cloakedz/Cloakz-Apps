// The lamp over the name: follows a mouse; drifts slowly by itself on phones; stays still if you asked for less motion.
(() => {
  const top = document.getElementById("top"), name = top.querySelector("h1");
  const light = (x, y) => {   // x and y from the header's top left corner
    top.style.setProperty("--x", x + "px"); top.style.setProperty("--y", y + "px");
    name.style.setProperty("--hx", x - name.offsetLeft + "px"); name.style.setProperty("--hy", y - name.offsetTop + "px");
  };
  const rest = t => light(top.clientWidth * (.5 - .32 * Math.cos(t)), name.offsetTop + name.offsetHeight / 2);
  rest(0); addEventListener("resize", () => rest(0)); document.fonts?.ready.then(() => rest(0));
  if (matchMedia("(hover: hover)").matches) top.addEventListener("pointermove", e => { const b = top.getBoundingClientRect(); light(e.clientX - b.left, e.clientY - b.top); });
  else if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let seen = true; new IntersectionObserver(([e]) => { if ((seen = e.isIntersecting)) requestAnimationFrame(step); }).observe(top);
    let last = -1; const step = now => { if (!seen || now === last) return; last = now; rest(now / 3200); requestAnimationFrame(step); };
  }
})();
