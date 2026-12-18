# 0011. Visual design: a bento Home, a glass dock, and the Midnight Iridescent look

Status: Accepted, 2026-12-07. Lands after M5, as a redesign of every page. Changed 2026-12-07: a dark mode was added. Changed 2026-12-18: the sidebar gave way to a Home of blocks and a floating dock, and the look became glass. Changed 2026-12-18, after a design review: the colours became "Midnight Iridescent" (dark) and "Porcelain" (light), glass got three thicknesses and bevelled edges, Home became a bento grid, and motion was extended to navigation, scrolling and the pointer.

## Context

The owner found the interface plain and asked for a modern look with animation, then for navigation made of blocks instead of a left sidebar, and a glassmorphism look inspired by Apple's apps (iOS 26 Liquid Glass, Reminders' smart lists, home-screen widgets). A review of the first glass version found: too many competing colours, charts in another colour family, flat glass, heavy numerals, a half-empty Study widget, a hard edge under the dock, generic motion, a pastel light mode, and a backdrop that kept every blurred panel re-rendering. The owner chose the "Midnight Iridescent" palette from three rendered options, a bento Home, every proposed motion, and equal care for light mode. ADR 0003 keeps the frontend to React and React DOM, loads nothing from other sites (no web fonts, no icon fonts) and allows no inline styles in the built page. Component and animation libraries would each be a new dependency that can read vault secrets once the vault exists.

## Decision

- **No UI, icon or animation library.** The look is one stylesheet, `frontend/src/styles.css`, built on design tokens (colours, glass, radii, shadows, easing) declared once in `:root`. Pointer effects and the time of day live in `frontend/src/effects.ts`, which only writes CSS variables and attributes.
- **Navigation.** There is no sidebar. The app opens on **Home** (`#/`), a bento grid: four task tiles (Inbox, Due, Waiting, Done today, in the manner of Reminders' smart lists) as a 2×2 block beside a square Study widget, then a folder per active context with its active projects and their open-task counts, and a block to add a context. Archived contexts sit in a disclosure below. A **floating glass dock** stays at the bottom of every page: Home, Study, Reports and Backups, a Capture button, the running timer and the theme switch. Capture opens a Spotlight-style sheet (also on Ctrl+K). Inner pages open with a back button to the level above.
- **Counts** come from `GET /api/tasks/counts`, computed with the same filters as the task views (ADR 0006).
- **Colour: Midnight Iridescent and Porcelain.**
  - Dark is near-black midnight (`#06070d`) lit by indigo, violet, teal and fuchsia; the accent is periwinkle `#aab4ff` (9.4:1 on the dark card).
  - Light is Porcelain, a cool near-white (`#f4f5f9`) lit faintly by the same family; the accent is indigo `#4f46e5` (6.3:1 on white, 5.5:1 on its glass), body text `#353a52`, quiet text `#5f6680` (5.0:1 on the glass).
  - The main action is an indigo-violet-fuchsia pill (`#4f46e5`, `#7c3aed`, `#c026d3`) under white text, 4.7:1 at its weakest.
  - Each task tile keeps its own hue (blue Inbox, violet Due turning rose when overdue, amber Waiting, green Done today) as a coloured glyph on tinted glass, not a solid disc; light mode uses darker glyph steps (each at least 4.7:1 on white).
  - The charts moved into the same family (ADR 0010).
- **Glass in three thicknesses**, as Apple's materials: thin for folders, lists, figures, panels and project cards; regular for tiles, widgets, the start form and the open session; thick for the dock, the capture sheet, the toast and the title bar. Charts, tables and the task editor are nearly opaque, so they carry no blur at all: that keeps the validated chart colours true and saves the GPU from re-blurring them while the aurora moves. Every pane is bevelled: a specular glow at its top-left, a light top edge and a darker inner bottom edge. Interactive blocks carry an iridescent rim. If Windows has "Transparency effects" turned off (`prefers-reduced-transparency`), the panels are solid.
- **Backdrop.** A slow aurora of four radial gradients with a faint grain (`frontend/public/grain.svg`). Its colours follow the time of day in Asia/Kolkata: cooler in the morning (sky, teal), indigo and violet in the afternoon, warmer in the evening (fuchsia, amber), deeper and dimmer at night. It moves slower than the page when scrolling (parallax).
- **Type.** Titles in Sitka, a serif that ships with Windows (lighter in dark mode, where light text looks bolder); body text and every number in Segoe UI Variable. Counts on the tiles use thin numerals. Nothing is downloaded.
- **Motion.** All of it is CSS or the browser's View Transitions API; `prefers-reduced-motion` turns it off.
  - **Navigation**: each route change is a view transition. Going deeper slides the page in from the right, going back slides it the other way, and moving between dock sections cross-fades with a slight zoom. Shared elements morph between pages: a tile's icon and label into the list's icon and title, a folder's icon and name into the context's header, a project link or card into the project's header. Only the one pair a navigation involves gets transition names, set by `route.ts` for that transition alone (other blocks would otherwise stay pinned while the page slides), and the page and dock are named only while the root has the `vt-nav` class, so the theme's circular reveal is unaffected.
  - **Springs**: hover, press and pop use spring curves written as CSS `linear()` easing, sampled from a damped spring.
  - **The dock's highlight** glides between items.
  - **Counts count up** when they appear and when they change (a registered custom property and a CSS counter); the number is also in the text for screen readers.
  - **Main actions ignite**: while unavailable they are plain glass, and the gradient fades in with a sheen sweep when they become available.
  - **Completing a task**: the tick pops with a small burst and the title strikes through; the write is sent 450 ms later so the moment can be seen, at once if the page closes first. Reopening is immediate.
  - **Light follows the pointer** across glass blocks, and tiles and project cards tilt slightly towards it (at most 5°), from one pointer listener in `effects.ts`.
  - **Scrolling**: content blurs and fades as it passes under the dock and the top edge; once a page's title has scrolled away, a slim glass title bar appears at the top, and the title fades and shrinks as it leaves. These are scroll-linked CSS animations (`animation-timeline: scroll()`).
  - **A countdown reaching zero** sends one ripple out from the ring.
- **Dark mode.** The dock's switch offers Light, Dark and System (the default), remembered in localStorage. `frontend/public/theme.js` sets the theme before the first paint (a file, because the CSP blocks inline scripts), and a switch reveals the new colours as a growing circle.
- **Icons** are hand-drawn 24×24 stroke paths in `frontend/src/icons.tsx`. **Controls** stay native elements restyled with CSS; a select's arrow is drawn with gradients, because the CSP blocks `data:` images.

## Consequences

- No new dependency, and `npm run build` still proves the page has no inline code.
- A colour written straight into a rule or a component, instead of a token, misses the other theme. New colours go into both theme blocks.
- Anything positioned `fixed` (the dock, the sheet, the toast, the title bar, the scroll edges, the aurora) must sit outside the glass panels and the page wrapper: `backdrop-filter` and `transform` make an element the containing block for fixed descendants.
- View transitions and scroll-linked animations need a Chromium browser (Edge, Chrome). Elsewhere pages change instantly with the rise-in animation, and the scroll effects are simply absent.
- A ticked task reaches the server 450 ms later than before. Nothing else about the data changes.
- Every project is two clicks from anywhere (Home, then its folder); the dock keeps Study, Reports, Backups and Capture one click away.
- The study timer's ring is a meter: its filled part is the share of the countdown studied, with a lighter step of the same hue as its track (the dataviz rule). It turns red in overtime and grey while paused.
- The Reports page leads with four figures for the week, read from the same weekly report as the tables.
