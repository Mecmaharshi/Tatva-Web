# 0003. Frontend: a React, TypeScript and Vite single-page app with minimal pinned dependencies

Status: Accepted, 2026-12-06. Lands with M0. Changed 2026-12-06: the Vitest test setup was removed at the owner's request.

## Context

React and TypeScript are a known stack. The vault (ADR 0001) needs real cryptography in the browser, so the frontend must be a client-side application rather than server-rendered pages. Any third-party code running in the page could read vault secrets once the vault is unlocked, so every dependency is a security risk. The server also sends a strict Content Security Policy (CSP): scripts only from the app's own origin, no inline scripts, no third-party scripts.

## Decision

- The frontend is a React + TypeScript single-page app in `frontend/`. Vite builds it into static files, which FastAPI serves (ADR 0002).
- Dependencies are minimal and pinned to exact versions (`save-exact` in `.npmrc`), and `package-lock.json` is committed. The only runtime dependencies are React and React DOM. A new dependency is added only when the feature that needs it arrives, and only if writing the small part actually needed is not reasonable.
- Nothing is loaded from a CDN or any other site: no scripts, styles or fonts.
- The production build contains no inline scripts, inline styles or `data:` URLs: Vite never inlines assets, and `npm run build` fails if `dist/index.html` contains any of them.
- There are no automated tests. `npm run build` type-checks with `tsc --noEmit` before it builds.

## Consequences

- The server can send a strict CSP with `script-src 'self'` and `style-src 'self'`, and no `unsafe-inline` or `unsafe-eval`.
- The Vite dev server injects inline scripts for hot reloading, so the strict CSP applies only to the built app that FastAPI serves. Changes that could conflict with the CSP must be checked against a production build.
- Routing, data fetching and charts are added only when a milestone needs them, each as its own dependency decision. M1 needed routing and data fetching and added no library for either: a few lines of hash routing (`#/inbox`, `#/project/<id>`) and `fetch` calls are enough.
- The crypto spec chose the browser's Web Crypto API alone (PBKDF2, HKDF and AES-GCM), so the vault adds no crypto library and the CSP stays strict. The code still goes through the vault's security review.
