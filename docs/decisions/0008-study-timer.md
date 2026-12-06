# 0008. Study timer: sessions recorded on the server, one at a time

Status: Accepted, 2026-12-07. Lands with M3.

## Context

The requirements fix what a session is: one timed block, a countdown or a stopwatch chosen each time, recorded against a subject the user manages. Paused time is excluded and the pauses are counted, a countdown runs on into overtime, and a session can carry a note. Planned and actual time must stay honest, because the weekly report compares them. A session can run for hours, across page reloads, a closed tab or the laptop sleeping.

## Decision

- Two synced tables, following ADR 0005: `subject` and `study_session`.
- Subjects are managed like contexts: created, renamed, archived and unarchived, never deleted, with names unique ignoring case. Archiving a subject is refused while one of its sessions is open.
- **The server records a session as it happens.** It stores `started_at`; `paused_at` while paused; `paused_seconds` and `pause_count` for finished pauses; and `ended_at`. Every start, pause, resume and stop is a versioned write. The browser only displays the time, so reloading or closing the tab loses nothing. A unique partial index allows only one open session (not ended and not deleted) at a time.
- **Actual time** is `ended_at − started_at − paused_seconds`. It is never stored; it is computed when needed.
- **Planned time** is a countdown's length (`planned_seconds`). A stopwatch session has none and counts toward actual time only. A countdown keeps timing past zero, and anything beyond the planned time is overtime.
- **Sessions are timed, never entered by hand.** Afterwards, the subject and the note can be changed. A finished session can be trimmed: its actual time is cut shorter, never longer, by moving its end earlier. A session can be deleted, softly; deleting an open session discards it. A session counts on the Asia/Kolkata day it started.
- **The zero alert.** When a countdown reaches zero, the page beeps (Web Audio, so no sound file), shows a desktop notification if the browser allows it, and puts the overtime in the tab title. The browser asks for notification permission once, when a countdown is started. Each session alerts once.
- Backups include both tables (ADR 0007). Snapshots from revision 0004, made before these tables existed, restore with no subjects and no sessions: `snapshot.UPGRADES` brings older snapshots up to the current revision.

## Consequences

- Trimming assumes that every pause happened before the new end. Pause intervals are not kept, so this is the best the record allows.
- Alerts need the app open in a browser tab, which may be in the background. With no tab open, the session keeps timing on the server but nothing beeps.
- Reports, the next milestone, compute from `started_at`, `ended_at`, `paused_seconds` and `planned_seconds`. A session that crosses midnight counts on the day it started.
