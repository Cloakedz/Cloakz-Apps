(() => {
  const layers = Array.from(document.querySelectorAll('.galaxy img'), image => ({
    image, depth: Number(image.dataset.depth)
  }));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const touch = matchMedia('(hover: none)');
  let x = 0, y = 0, targetX = 0, targetY = 0, frame = 0, last = 0;

  function schedule() {
    if (!frame && !reduced.matches) frame = requestAnimationFrame(draw);
  }
  function draw(now) {
    frame = 0;
    const dt = last ? Math.min(now - last, 50) : 16;
    const ease = 1 - Math.exp(-.0075 * dt);
    x += (targetX - x) * ease;
    y += (targetY - y) * ease;
    const width = Math.min(innerWidth * .045, 56);
    const height = Math.min(innerHeight * .045, 40);
    for (const { image, depth } of layers) {
      // Moving the sky opposite the pointer mimics looking through the game window.
      const dx = touch.matches ? .58 * Math.sin(now * .00021 + depth) : -x;
      const dy = touch.matches ? .34 * Math.sin(now * .00029 - depth) : -y;
      image.style.transform = `translate3d(${dx * width * depth}px,${dy * height * depth}px,0)`;
    }
    last = now;
    if (touch.matches || Math.abs(targetX - x) + Math.abs(targetY - y) > .001) schedule();
    else last = 0;
  }
  function center() {
    targetX = targetY = 0;
    schedule();
  }
  function reset() {
    cancelAnimationFrame(frame);
    frame = last = x = y = targetX = targetY = 0;
    for (const { image } of layers) image.style.transform = '';
    if (touch.matches) schedule();
  }
  const axis = (point, size) => Math.max(-1, Math.min(1, point * 2 / Math.max(1, size) - 1));
  window.addEventListener('pointermove', event => {
    if (reduced.matches || touch.matches || event.pointerType === 'touch') return;
    targetX = axis(event.clientX, innerWidth);
    targetY = axis(event.clientY, innerHeight);
    schedule();
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', center);
  window.addEventListener('blur', center);
  window.addEventListener('resize', schedule);
  reduced.addEventListener('change', reset);
  touch.addEventListener('change', reset);
  reset();
})();
