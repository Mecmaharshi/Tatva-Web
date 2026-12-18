// The floating glass dock (ADR 0011): Home, Study, Reports and Backups, Capture, the running
// timer and the theme switch. Also the Spotlight-style capture sheet it opens.

import { useEffect, useLayoutEffect, useRef } from "react";

import { Icon, type IconName } from "./icons";
import { href, type Route } from "./route";
import { TimerChip } from "./StudyPage";
import { CaptureForm } from "./TaskList";
import { useTheme, type ThemeChoice } from "./theme";

const DESTINATIONS: { page: "home" | "study" | "reports" | "backups"; label: string; icon: IconName }[] = [
  { page: "home", label: "Home", icon: "home" },
  { page: "study", label: "Study", icon: "timer" },
  { page: "reports", label: "Reports", icon: "chart" },
  { page: "backups", label: "Backups", icon: "cloud" },
];

/** Lists, contexts and projects all open from Home, so the dock marks Home for them. */
function section(route: Route): string {
  return route.page === "study" || route.page === "reports" || route.page === "backups" ? route.page : "home";
}

export function Dock({ route, onCapture }: { route: Route; onCapture: () => void }) {
  const current = section(route);
  const indicator = useRef<HTMLSpanElement>(null);
  const items = useRef(new Map<string, HTMLAnchorElement>());

  // One highlight glides to the current item, rather than each item lighting up on its own.
  useLayoutEffect(() => {
    const place = () => {
      const item = items.current.get(current);
      const pill = indicator.current;
      if (!item || !pill) return;
      pill.style.setProperty("--x", `${item.offsetLeft}px`);
      pill.style.setProperty("--w", `${item.offsetWidth}px`);
      // Glide only after the first placement, so the pill doesn't fly in from the edge on load.
      if (!pill.dataset.ready) requestAnimationFrame(() => (pill.dataset.ready = "yes"));
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [current]);

  return (
    <nav className="dock" aria-label="Main">
      <span className="dock-indicator" ref={indicator} aria-hidden="true" />
      {DESTINATIONS.map((destination) => (
        <a
          key={destination.page}
          ref={(element) => {
            if (element) items.current.set(destination.page, element);
          }}
          href={href({ page: destination.page })}
          className="dock-item"
          aria-current={current === destination.page ? "page" : undefined}
        >
          <Icon name={destination.icon} size={20} />
          <span>{destination.label}</span>
        </a>
      ))}
      <span className="dock-divider" aria-hidden="true" />
      <button
        type="button"
        className="dock-capture"
        aria-label="Capture a task"
        title="Capture a task (Ctrl+K)"
        onClick={onCapture}
      >
        <Icon name="plus" size={22} />
      </button>
      <TimerChip />
      <ThemeSwitch />
    </nav>
  );
}

const THEMES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "monitor" },
];

/** Light, dark, or follow Windows. */
function ThemeSwitch() {
  const [theme, setTheme] = useTheme();
  return (
    <fieldset className="theme-switch">
      <legend className="visually-hidden">Theme</legend>
      {THEMES.map((option) => (
        <label key={option.value} className={theme === option.value ? "selected" : ""} title={option.label}>
          <input
            type="radio"
            name="theme"
            value={option.value}
            checked={theme === option.value}
            onChange={(event) => {
              const box = event.currentTarget.parentElement!.getBoundingClientRect();
              setTheme(option.value, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
            }}
          />
          <Icon name={option.icon} size={16} />
          <span className="visually-hidden">{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** Capture from anywhere, like Spotlight: a task lands in the inbox and the sheet closes. */
export function CaptureSheet({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="capture-title">
        <h2 id="capture-title" className="sheet-title">
          <Icon name="inbox" size={20} />
          Capture to the Inbox
        </h2>
        <CaptureForm placeholder="What needs doing?" autoFocus onAdded={onClose} />
        <p className="hint">Enter to add · Esc to close</p>
      </div>
    </div>
  );
}
