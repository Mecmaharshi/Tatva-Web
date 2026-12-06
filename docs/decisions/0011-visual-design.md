# 0011. Visual design: one stylesheet, hand-drawn icons and CSS motion

Status: Accepted, 2026-12-07. Lands after M5, as a redesign of every page. Changed 2026-12-07: a dark mode was added.

## Context

The owner found the interface plain and asked for a modern look with animation. ADR 0003 keeps the frontend to React and React DOM, loads nothing from other sites (no web fonts, no icon fonts) and allows no inline styles in the built page. Component and animation libraries would each be a new dependency that can read vault secrets once the vault exists.

## Decision

- **No UI, icon or animation library.** The look is one stylesheet, `frontend/src/styles.css`, built on design tokens (colours, radii, shadows, easing) declared once in `:root`.
- **Type** is the system's: Segoe UI Variable on Windows 11, falling back to Segoe UI and `system-ui`. Nothing is downloaded.
- **Icons** are hand-drawn 24×24 stroke paths in `frontend/src/icons.tsx`, rendered as inline SVG.
- **Colour.** Indigo is the accent (`#4f46e5`, 6.3:1 on white). Red, amber and green are kept for status (overdue, waiting, success). The charts keep their validated palette (ADR 0010).
- **Dark mode.** The sidebar offers Light, Dark and System (the default, which follows Windows), remembered in the browser's localStorage. Every colour is a token in `:root`, and `:root[data-theme="dark"]` gives each token its dark value. Those values are chosen for the dark surface, not inverted: the accent lightens to `#818cf8` (6.0:1 on the dark card `#15171e`), buttons keep a darker fill `#5b52f0` under white text (5.4:1), and the charts take the dataviz palette's dark steps (ADR 0010).
- **No flash of the wrong theme.** `frontend/public/theme.js` is a small blocking script in the head of `index.html` that sets `data-theme` before the first paint. It is a file, not inline code, because the CSP blocks inline scripts. Switching theme reveals the new colours as a circle growing from the switch, through the browser's View Transitions API; without that API, or with reduced motion, the theme just changes.
- **Motion is CSS only**: pages and list rows fade in, checkboxes pop, columns grow and lines draw in, and the countdown ring sweeps. Values that change at runtime (a row's stagger index, the ring's progress) are set through React's `style` prop, which writes through the CSSOM and so passes the strict CSP. `prefers-reduced-motion` turns all of it off.
- **Controls** stay native elements (checkbox, select, radio, file input) restyled with CSS, so keyboard use and screen readers work as before. A select's arrow is drawn with gradients, because the CSP blocks `data:` images.

## Consequences

- No new dependency, and `npm run build` still proves the page has no inline code.
- A colour written straight into a rule or a component, instead of a token, stays light in dark mode. New colours go into both theme blocks.
- Restyling means editing `styles.css`; most components only gained class names, icons and small wrappers.
- The study timer shows a ring whose filled part is the share of the countdown studied, with a lighter step of the same hue as its track (the dataviz meter rule). It turns red in overtime and grey while paused.
- The Reports page leads with four figures for the week (studied, planned, studied in countdowns, stopwatch), read from the same weekly report as the tables.
