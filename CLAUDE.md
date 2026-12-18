# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Git: the user commits and pushes

Never run `git commit` or `git push`, and never amend, tag or create commits by any other means. When work reaches a sensible point to commit or push, tell the user, list what changed, suggest a commit message, and say whether `npm run build` passes and the server starts.

## Project state

M0 (scaffolding and ADRs) is done: the server, localhost hardening, Alembic and autostart. M0 also built an app login and a test suite; the user had both removed. The app opens without a password (ADR 0004), and there are no automated tests. M1 (work items) is built; it is done when the user uses it daily instead of their current tool. M1's open questions were answered on 2026-12-07 and recorded in ADR 0006. M2 (backups) is built and its answers are in ADR 0007; it works only once the user finishes the Google Cloud setup in the README, and the Drive calls have not run against real Google yet. M3 (study timer) is built; its requirements and data model were written first, in the requirements doc and ADR 0008. M4 (reports) is built as tables (ADR 0009), and M5 (charts: a 12-month heatmap and three weekly trends) is built as hand-written SVG (ADR 0010). That completes v1's milestones. Every page was then restyled (ADR 0011): since 2026-12-18 there is no sidebar, but a Home of blocks and a floating glass dock. The vault's crypto spec, requirements and data model are written (`docs/vault-crypto-spec.md`, and the requirements doc) and await the user's sign-off; no vault code exists yet. The source of truth for scope is `Personal web app v1 requirements and M1 data model (v0.1) (export).md`, and the decisions are in `docs/decisions/` (ADRs 0001–0011). Read both before starting a milestone. The app and repository names are still undecided; the database and role are named `tatvaweb` after the folder. One-time setup is in `README.md`.

## Commands

The laptop runs Windows. The paths below assume the venv at `backend/.venv`; under Git Bash, use `.venv/Scripts/python.exe`.

Backend (run in `backend/`):

```
.venv/Scripts/python -m uvicorn app.main:app --reload   # dev server on 127.0.0.1:8000 (uvicorn's defaults)
.venv/Scripts/python -m alembic upgrade head                        # apply migrations
.venv/Scripts/python -m alembic check                               # fail if the models and the migrated database differ
.venv/Scripts/python -m alembic revision -m "add work items" --rev-id 0006   # new migration: write it by hand, numbered
```

Run Python tools as modules (`python -m uvicorn`, `python -m alembic`, `python -m pip`). Application Control blocks the `.exe` launchers that pip puts in `.venv/Scripts/`.

Frontend (run in `frontend/`):

```
npm run dev                          # Vite on http://localhost:5173, proxying /api to 127.0.0.1:8000
npm run typecheck                    # tsc --noEmit
npm run build                        # typecheck, build to dist/, then fail if index.html has inline code
```

There are no automated tests: the user removed them, and that overrides non-functional requirement 7. Don't add tests or a test setup unless the user asks. Check a change by running `npm run build`, `alembic check` after a migration, and starting the server.

To look at a page without a browser tool: run the backend on a spare port against the `_test` database (`APP_DATABASE_URL` from `APP_TEST_DATABASE_URL`, and `APP_BACKUP_KEY_FILE` / `APP_SAFETY_COPY_DIR` pointed elsewhere), then screenshot it with headless Edge: `msedge.exe --headless=new --hide-scrollbars --user-data-dir=<scratch> --window-size=1280,2000 --virtual-time-budget=10000 --screenshot=<file.png> http://127.0.0.1:<port>/#/reports`. Run it through PowerShell's `Start-Process -Wait`; from Git Bash it writes nothing.

## Architecture

- **One process, one origin.** `app/main.py` defines the FastAPI `app`: the JSON API under `/api`, and `frontend/dist` mounted at `/` as static files. The mount comes last so API routes win, so add routes above it. In production, `app/serve.py` runs it on 127.0.0.1:8000 with file logging; the Startup-folder shortcut from `scripts/install-autostart.ps1` launches that with `pythonw`. Migrations never run at startup.
- **Settings** come from `APP_*` environment variables or `backend/.env` (`app/settings.py`).
- **Security middleware** (`app/security.py`) wraps every request. It rejects Host headers other than `127.0.0.1` and `localhost` (against DNS rebinding). For `/api` it refuses `Sec-Fetch-Site` values of cross-site or same-site, refuses an `Origin` that isn't `http://{Host}`, and requires `Origin` on writes. It adds the strict CSP and other headers to every response.
- **No login** (ADR 0004): routes need no auth dependency, and there are no sessions or CSRF tokens. The security middleware alone keeps other websites out, so a GET route must never change data: writes use POST, PUT, PATCH or DELETE, which must carry `Origin`. Don't bring back a login unless the user asks; the M0 version is in commit 761c55c.
- **Dev proxy**: `vite.config.ts` proxies `/api` with `changeOrigin: false`, so the backend sees `Host` and `Origin` both as `localhost:5173`. With the string shorthand, Vite sets `changeOrigin: true`, and every write is then refused as cross-origin.
- **Database**: SQLAlchemy 2 (sync) with psycopg 3. `app/db.py` creates the engine, which forces UTC on every connection, and the `Db` annotation gives each request a session. Models are in `app/models.py`, with a naming convention for constraints. Every schema change needs a migration and a matching model change; `alembic check` confirms they match.
- **Work-item API**: one router per table (`app/contexts.py`, `app/projects.py`, `app/tasks.py`), included in `main.py` above the frontend mount. `app/records.py` holds the shared rules: `load_for_write` locks a row, returns 409 on a stale version and bumps `version` and `updated_at`; `get_live` skips soft-deleted rows. A PUT replaces every user-set field (ADR 0005). Reordering is `POST /api/tasks/{id}/move` with neighbour ids; positions never leave the server.
- **Backups** (ADR 0007): `app/snapshot.py` builds, encrypts (AES-256-GCM) and restores snapshots of the synced tables (`TABLES`, parents first; add any new synced table there, and an entry to `UPGRADES` so older snapshots still restore). `app/gdrive.py` is Google sign-in and Drive over `urllib`, with no Google library. `app/dpapi.py` wraps Windows DPAPI for the backup key file and refresh tokens. `app/backups.py` holds the routes, the daily scheduler thread (started in `main.py`'s lifespan), retention and restore; a lock allows one backup or restore at a time. Google's sign-in redirect lands on `GET /` with `?state=`, which `main.py` hands to `backups.finish_sign_in`. `backup_account` and `backup_run` are server state, outside ADR 0005. A migration that adds or changes a synced table must add an `UPGRADES` entry in `snapshot.py`, or older backups can no longer be restored.
- **Study timer** (ADR 0008): `app/subjects.py` and `app/study.py`. The server records each session as it happens (start, pause, resume, stop are versioned writes); actual time is computed, never stored. A unique partial index allows one open session. In the frontend, `timer.ts` holds the time maths and the zero alert (one `setTimeout`, not polling, because background tabs throttle intervals), and `StudyPage.tsx` holds the page, Home's `StudyWidget` and the dock's `TimerChip`.
- **Reports** (ADR 0009): `app/reports.py` adds up a Sunday-to-Saturday week of sessions on request, reusing `study.actual_seconds`; nothing is stored. Planned (countdown lengths) is compared with the time studied in those countdowns; stopwatch time is separate. `ReportsPage.tsx` shows the two tables.
- **Charts** (ADR 0010): `frontend/src/charts.tsx` holds the SVG heatmap, column chart and line chart, with no chart library; `StudyCharts.tsx` feeds them from `GET /api/reports/days` and `/api/reports/weeks`. They follow the dataviz skill: palette slots 1–3 validated with its checker, one axis, tooltips with keyboard parity, and a table view per chart. Subject colours come from the 52-week ranking so a range switch never repaints them.
- **Frontend**: no router or data library (ADR 0003). `route.ts` is hash routing, `store.ts` holds contexts, projects and a `dataVersion` counter. Every write goes through `useWrite`, which reports errors and bumps the counter so every view refetches. `TaskList.tsx` has the rows, the inline editor, drag-to-reorder and quick capture; `pages.tsx` has the views; `HomePage.tsx` is the hub (`#/`); `Dock.tsx` has the dock, the theme switch and the capture sheet (Ctrl+K). Home's counts come from `GET /api/tasks/counts`, which uses the same filters as the task views.
- **Look** (ADR 0011): "Midnight Iridescent" (dark) and "Porcelain" (light): glass in three thicknesses (thin, regular, thick; charts, tables and the task editor are nearly opaque with no blur) over a drifting aurora whose colours follow the time of day. One stylesheet, `styles.css`, built on the tokens in its `:root` (colours, glass, springs, radii, shadows); use them rather than new literal colours, and a new kind of card joins the right material's selector list near the top. Titles are in Sitka (serif, ships with Windows), body and numbers in Segoe UI Variable. Icons are hand-drawn SVG paths in `icons.tsx`; `controls.tsx` has `PageHeader` (optional back button), `Loading` and `shared(key, part)`, which marks the blocks that morph between pages. Motion: `route.ts` runs each navigation as a view transition (slide by depth; it names only the one morphing pair), `effects.ts` writes CSS variables for the pointer light, tile tilt and time of day, ticking a task saves 450 ms later so its moment shows, and the title bar, header fade and aurora parallax are scroll-driven CSS. `prefers-reduced-motion` turns motion off; `prefers-reduced-transparency` makes the glass solid. No UI, icon or animation library, and no web fonts. Dark mode: every colour is a token with a dark value in `:root[data-theme="dark"]` (charts too, ADR 0010); `public/theme.js` sets `data-theme` before the first paint (a file because the CSP blocks inline scripts); `theme.ts` and the dock's switch change it. Write only standard CSS properties (`backdrop-filter`, `mask`): the build's minifier (Lightning CSS) adds prefixes, and given both a prefixed and a standard form it keeps only the last one. Anything `position: fixed` (dock, sheet, toast, title bar, scroll edges, aurora) must sit outside the glass and the `.page` wrapper, which would otherwise become its containing block.

## Environment gotchas

- Windows Application Control on this laptop blocks some compiled Python extensions (DLLs). SQLAlchemy's compiled extensions are blocked, so `requirements.txt` pins SQLAlchemy's pure-Python `py3-none-any` wheel by URL and hash. Keep it that way when upgrading. If another package fails with "An Application Control policy has blocked this file", look for a pure-Python wheel; never try to get around the policy. `cryptography`'s compiled extension does load (checked 2026-12-07).
- `backend/backup-key.dpapi` (the backup key) and `backend/backups/` (pre-restore copies) are git-ignored and must never be committed or deleted. When testing backups, point `APP_BACKUP_KEY_FILE` and `APP_SAFETY_COPY_DIR` somewhere else.
- Dependencies are pinned exactly. Python: `requirements.txt` holds the full freeze. Node: `.npmrc` sets `save-exact`. Adding a frontend dependency needs a reason (ADR 0003).

## Build order rules

- The milestones are M0 (done), M1 (work items, built), M2 (backup and restore, built, straight after M1 because real data lands in M1) M3 (study timer, built), M4 (reports as tables, built) and M5 (charts, built). The vault sits behind its own security gate.
- No milestone adds code, settings or modules before the feature that uses them. Don't scaffold ahead; for example, add a router or a UUIDv7 helper in M1, when they are first needed.
- The study timer and the vault each get their own requirements and data model before their milestone starts.
- Vault: no vault code until the user signs off `docs/vault-crypto-spec.md`; then it is built with test data only, and no real secret goes in until a security review of the implementation is also signed off (ADR 0001). The reviewer is undecided. Use only Web Crypto (no crypto library, no WebAssembly), and follow the spec's section 14 checks.
- ADRs live in `docs/decisions/`. When a decision changes or a new one is made, update or add an ADR before the code it governs.
- ADR 0006 lists open questions that must be answered before the first M1 migration (what happens to tasks of archived or deleted projects, inbox context, manual reorder, a "waiting on" note, and the proposed views). Ask instead of assuming.

## Data model conventions (every synced table, from M1; see ADR 0005)

- `id`: a UUIDv7 primary key (Python 3.14 has `uuid.uuid7()`).
- `created_at`, `updated_at`: `timestamptz`, UTC, not null.
- `version`: starts at 1 and goes up by 1 on every write. Every write carries the version the client read; a stale version returns **409 Conflict** and changes nothing. The latest write wins for the whole record.
- `deleted_at`: a soft delete. Never hard-delete synced rows. Uniqueness constraints and view indexes are partial, covering only rows that are not deleted.
- Enumerated values are `text` with a `CHECK` constraint, not PostgreSQL `ENUM`.
- Timestamps are stored in UTC and shown in `Asia/Kolkata`. Calendar dates such as `task.due_date` are `date` values in Asia/Kolkata.

M1's tables are `context` → `project` → `task`. A task with no project is in the inbox and has no context. `task.completed_at` is set exactly when `status = 'done'`, and `task.waiting_on` is null unless `status = 'waiting'`; CHECK constraints enforce both. `task.position` (`numeric`) is one manual order across all tasks. Contexts and projects are archived, never deleted. Archiving is refused while anything inside is still open, and nothing open can be created in or moved into an archived context or project (ADR 0006). Foreign keys are `ON DELETE RESTRICT`. The column table and indexes are in the requirements doc.
