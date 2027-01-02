"use strict";
/* Decoration that never stops (glowing name, pulsing logo, sparks) used to be redrawn as often as the monitor can show:
   240 times a second on a 240 Hz screen, which took more than a whole processor core. It now moves 24 times a second,
   and stands still while you're in another app or a game. */
(() => {
  const SLOW = new Set(["nameRoll", "glowRoll", "cg", "ufxRun", "rcSweep", "bwTopSweep", "trBlink", "duskShine", "eq"]);
  const ALWAYS = new Set(["eq"]);   // the music bars keep going while you're elsewhere
  const STEP = 1000 / 24;
  let held = [];
  const gather = () => {
    held = document.getAnimations().filter(a => SLOW.has(a.animationName));
    for (const a of held) if (a.playState === "running") a.pause();
  };
  // Blackwall's window says itself when it's in front (a page inside it can have the focus); elsewhere the page knows
  const away = () => typeof window.winFront === "boolean" ? !window.winFront : !document.hasFocus();
  setInterval(() => {
    if (document.hidden || !held.length) return;
    const rest = away();
    for (const a of held) if (a.playState === "paused" && (!rest || ALWAYS.has(a.animationName))) a.currentTime += STEP;
  }, STEP);
  setInterval(() => { if (!document.hidden) gather(); }, 500);
  gather();
})();
