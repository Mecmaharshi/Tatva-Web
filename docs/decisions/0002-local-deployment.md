# 0002. Local deployment: FastAPI and PostgreSQL on 127.0.0.1, serving the web app, started at login

Status: Accepted, 2026-12-06. Lands with M0.

## Context

v1 has one user, on one Windows laptop, using a desktop browser. PostgreSQL is already installed on the laptop, and FastAPI is a known stack. There should be only one thing to start. Later the app becomes the sync hub for a redesigned Tatva on Android, but v1 runs only on the laptop.

## Decision

- One FastAPI process (uvicorn, one worker) serves the JSON API under `/api` and the built frontend (`frontend/dist`) from the same origin.
- It listens on `127.0.0.1:8000` only (uvicorn's default port; changed from 8765 on 2026-12-06), and on no other network interface.
- Data lives in the laptop's existing PostgreSQL, in its own database owned by its own role. Every connection uses UTC as its time zone.
- The server starts at Windows login from a shortcut in the user's Startup folder that runs `pythonw -m app.serve` with no console window, logging to `backend/logs/`. Creating the shortcut needs no administrator rights; `scripts/install-autostart.ps1` creates and removes it.
- Database migrations run manually (`alembic upgrade head`), never at server start, so a migration never runs unattended.

## Consequences

- Any web page open in the same browser can still send requests to `127.0.0.1`. The server therefore accepts only allow-listed Host headers (against DNS rebinding), refuses cross-origin requests, and requires an `Origin` header on every API write. There is no app login (ADR 0004).
- Until M2 adds backups to Google Drive (ADR 0007), losing the laptop means losing the data.
- The app works only while PostgreSQL's Windows service is running. The server still starts if the database is not ready, and its requests fail until the database is.
- v1 cannot be used from a phone, and Tatva cannot sync. Making the server reachable beyond the laptop needs its own decision.
