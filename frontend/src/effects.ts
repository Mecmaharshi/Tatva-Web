// Ambient effects (ADR 0011): light that follows the pointer across glass, a slight tilt on tiles
// and project cards, and the aurora's time of day. Everything here only writes CSS variables and
// attributes through the CSSOM, so the strict CSP is untouched; styles.css does the drawing.

import { hourInKolkata } from "./dates";

/** Glass blocks that catch the pointer's light. */
const LIT = ".tile, .widget, .folder, .stat, .project-card, .dock";
/** Blocks that also tilt towards the pointer, at most this many degrees. */
const TILTED = ".tile, .project-card";
const MAX_TILT = 5;

function daypart(): string {
  const hour = hourInKolkata();
  if (hour < 5 || hour >= 21) return "night";
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

export function installEffects(): void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let lit: HTMLElement | null = null;
  let last: PointerEvent | null = null;
  let frame = 0;

  const settle = (element: HTMLElement) => {
    element.style.removeProperty("--rx");
    element.style.removeProperty("--ry");
  };

  // One listener for the whole page, at most once per frame.
  const follow = () => {
    frame = 0;
    const target = last?.target instanceof Element ? last.target.closest<HTMLElement>(LIT) : null;
    if (lit && lit !== target) settle(lit);
    lit = target;
    if (!target || !last) return;
    const box = target.getBoundingClientRect();
    const x = last.clientX - box.left;
    const y = last.clientY - box.top;
    target.style.setProperty("--mx", `${x}px`);
    target.style.setProperty("--my", `${y}px`);
    if (!still.matches && target.matches(TILTED)) {
      target.style.setProperty("--rx", `${(0.5 - y / box.height) * 2 * MAX_TILT}deg`);
      target.style.setProperty("--ry", `${(x / box.width - 0.5) * 2 * MAX_TILT}deg`);
    }
  };

  document.addEventListener(
    "pointermove",
    (event) => {
      last = event;
      frame ||= requestAnimationFrame(follow);
    },
    { passive: true },
  );
  // The pointer left the window: let the tilted block settle.
  document.addEventListener("pointerout", (event) => {
    if (event.relatedTarget === null && lit) {
      settle(lit);
      lit = null;
    }
  });

  // The aurora's colours follow the time of day; checked every five minutes.
  const root = document.documentElement;
  const setDaypart = () => {
    root.dataset.daypart = daypart();
  };
  setDaypart();
  window.setInterval(setDaypart, 5 * 60 * 1000);
}
