# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Git: the user commits and pushes

Never run `git commit` or `git push`, and never amend, tag or create commits by any other means. When work reaches a sensible point to commit or push, tell the user, list what changed, suggest a commit message, and say whether the tests pass.

## Project state

M0 (scaffolding and ADRs) is done: the server, app login, localhost hardening, Alembic, tests, an optional pre-commit hook and autostart. The source of truth for scope is `Personal web app v1 requirements and M1 data model (v0.1) (export).md`, and the decisions are in `docs/decisions/` (ADRs 0001–0007). Read both before starting a milestone. The app and repository names are still undecided; the database and role are named `tatvaweb` after the folder. One-time setup is in `README.md`.

## Commands

The laptop runs Windows. The paths below assume the venv at `backend/.venv`; under Git Bash, use `.venv/Scripts/python.exe`.

Backend (run in `backend/`):

```
.venv/Scripts/python -m pytest                                   # all tests (needs APP_TEST_DATABASE_URL)
.venv/Scripts/python -m pytest tests/test_auth.py::test_logout   # a single test
.venv/Scripts/python -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8765 --reload   # dev server
.venv/Scripts/python -m alembic upgrade head                     # apply migrations
.venv/Scripts/python -m alembic revision -m "add work items" --rev-id 0002   # new migration: write it by hand, numbered
.venv/Scripts/python -m app.cli set-password                     # set the app login password
```

Frontend (run in `frontend/`):

```
npm run dev                          # Vite on http://localhost:5173, proxying /api to 127.0.0.1:8765
npm test                             # Vitest, once
npx vitest run src/api.test.ts -t "CSRF"   # a single file or test name
npm run typecheck                    # tsc --noEmit
npm run build                        # typecheck, build to dist/, then fail if index.html has inline code
```

Tests are not enforced on commit or push. This is the user's choice, and it overrides non-functional requirement 7 ("tests run before every commit"). `.githooks/pre-commit` (backend tests, typecheck, frontend tests) is opt-in only: `git config core.hooksPath .githooks`. Don't enable it unless the user asks.

## Architecture

- **One process, one origin.** `app/main.py:create_app()` builds the FastAPI app: the JSON API under `/api`, and `frontend/dist` mounted at `/` as static files (mounted last, so API routes win). In production, `app/serve.py` runs it on 127.0.0.1:8765 with file logging; the Startup-folder shortcut from `scripts/install-autostart.ps1` launches that with `pythonw`. Migrations never run at startup.
- **Settings** come from `APP_*` environment variables or `backend/.env` (`app/settings.py`). Tests read `APP_TEST_DATABASE_URL` separately, and `tests/conftest.py` refuses to run unless the database name ends in `_test`, because each run drops and recreates the `public` schema and then runs `alembic upgrade head`.
- **Security middleware** (`app/security.py`) wraps every request. It rejects Host headers other than `127.0.0.1` and `localhost` (against DNS rebinding). For `/api` it refuses `Sec-Fetch-Site` values of cross-site or same-site, refuses an `Origin` that isn't `http://{Host}`, and requires `Origin` on writes. It adds the strict CSP and other headers to every response.
- **Auth** (`app/auth.py`): every new authenticated route must depend on `require_login` (the `LoggedIn` annotation). It validates the session cookie and, on anything but GET or HEAD, checks the `X-CSRF-Token` header against the session's token. The frontend gets that token from login or `GET /api/auth/session` and passes it to `apiFetch` (`frontend/src/api.ts`), which adds it to writes. The login password is set only through the CLI.
- **Dev proxy**: `vite.config.ts` proxies `/api` with `changeOrigin: false`, so the backend sees `Host` and `Origin` both as `localhost:5173`. With the string shorthand, Vite sets `changeOrigin: true`, and every write is then refused as cross-origin.
- **Database**: SQLAlchemy 2 (sync) with psycopg 3. `make_engine` forces UTC on every connection. Models are in `app/models.py`, with a naming convention for constraints. `tests/test_migrations.py` downgrades and upgrades every migration, and fails if the models and migrations drift apart. Every schema change needs a migration and a matching model change.

## Environment gotchas

- Windows Application Control on this laptop blocks some compiled Python extensions (DLLs). SQLAlchemy's compiled extensions are blocked, so `requirements.txt` pins SQLAlchemy's pure-Python `py3-none-any` wheel by URL and hash. Keep it that way when upgrading. If another package fails with "An Application Control policy has blocked this file", look for a pure-Python wheel; never try to get around the policy.
- Dependencies are pinned exactly. Python: `requirements.txt` holds the full runtime freeze, and `requirements-dev.txt` adds the test-only packages. Node: `.npmrc` sets `save-exact`. Adding a frontend dependency needs a reason (ADR 0003).
- The test client uses `httpx2`, not `httpx` (Starlette deprecated `httpx`).

## Build order rules

- The milestones are M0 (done), M1 (work items), and M2 (backup and restore, straight after M1 because real data lands in M1). The study timer and reports follow, with charts last. The vault sits behind its own security gate.
- No milestone adds code, settings or modules before the feature that uses them. Don't scaffold ahead; for example, add a router or a UUIDv7 helper in M1, when they are first needed.
- The study timer and the vault each get their own requirements and data model before their milestone starts.
- Vault: no real secrets until a crypto spec and a security review are signed off (ADR 0001).
- ADRs live in `docs/decisions/`. When a decision changes or a new one is made, update or add an ADR before the code it governs.
- ADR 0006 lists open questions that must be answered before the first M1 migration (what happens to tasks of archived or deleted projects, inbox context, manual reorder, a "waiting on" note, and the proposed views). Ask instead of assuming.

## Data model conventions (every synced table, from M1; see ADR 0005)

- `id`: a UUIDv7 primary key (Python 3.14 has `uuid.uuid7()`).
- `created_at`, `updated_at`: `timestamptz`, UTC, not null.
- `version`: starts at 1 and goes up by 1 on every write. Every write carries the version the client read; a stale version returns **409 Conflict** and changes nothing. The latest write wins for the whole record.
- `deleted_at`: a soft delete. Never hard-delete synced rows. Uniqueness constraints and view indexes are partial, covering only rows that are not deleted.
- Enumerated values are `text` with a `CHECK` constraint, not PostgreSQL `ENUM`.
- Timestamps are stored in UTC and shown in `Asia/Kolkata`. Calendar dates such as `task.due_date` are `date` values in Asia/Kolkata.
- The auth tables `app_login` and `app_session` are the server's own state, are never synced, and are exempt (ADR 0004).

M1's tables are `context` → `project` → `task`. A task with no project is in the inbox. `task.completed_at` is set exactly when `status = 'done'`, enforced by a CHECK constraint. Foreign keys are `ON DELETE RESTRICT`. The column table and indexes are in the requirements doc.
