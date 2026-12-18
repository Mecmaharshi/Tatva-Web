// The colour theme (ADR 0011): light, dark, or the system's. public/theme.js applies the stored
// choice before the first paint; this hook changes it afterwards.

import { useEffect, useState } from "react";

export type ThemeChoice = "light" | "dark" | "system";

const KEY = "theme"; // the key public/theme.js reads
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

function stored(): ThemeChoice {
  const value = localStorage.getItem(KEY);
  return value === "light" || value === "dark" ? value : "system";
}

function apply(choice: ThemeChoice): void {
  const dark = choice === "dark" || (choice === "system" && systemDark.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** The current choice, and a setter that reveals the new colours as a circle growing from `from`. */
export function useTheme(): [ThemeChoice, (choice: ThemeChoice, from: { x: number; y: number }) => void] {
  const [choice, setChoice] = useState(stored);

  // While the choice is "system", follow Windows when it switches between light and dark.
  useEffect(() => {
    if (choice !== "system") return;
    const follow = () => apply("system");
    systemDark.addEventListener("change", follow);
    return () => systemDark.removeEventListener("change", follow);
  }, [choice]);

  function change(next: ThemeChoice, from: { x: number; y: number }) {
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
    setChoice(next);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !("startViewTransition" in document)) return apply(next);
    // The reveal's centre, read by the theme-reveal keyframes in styles.css.
    const root = document.documentElement;
    root.style.setProperty("--reveal-x", `${from.x}px`);
    root.style.setProperty("--reveal-y", `${from.y}px`);
    root.classList.add("theme-reveal"); // scopes the circle to this transition, not to page changes
    const transition = document.startViewTransition(() => apply(next));
    void transition.finished.finally(() => root.classList.remove("theme-reveal"));
  }

  return [choice, change];
}
