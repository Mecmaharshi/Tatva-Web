# Personal web app: v1 requirements and M1 data model (v0.1)

Dec 6, 2026 · @Maharshi

## Summary

Version 1 is a single-user web app on Maharshi's laptop that manages work items across contexts, records study sessions, and backs everything up to several Google Drive accounts. A zero-knowledge credential vault follows once a crypto spec and a security review are signed off.

It later becomes the data and sync hub for a redesigned Tatva (Android). Its data model is therefore sync-ready from the first migration, even though v1 runs online only on one laptop.

## Decisions

| Topic | Decision | Why |
| --- | --- | --- |
| Purpose | Fix scattered credentials, work items lost across contexts, and unreliable data. Success = fast, safe credential lookup and an honest planned-vs-done view. | The sharpest current pains; data was lost before with Obsidian. |
| Tatva | Share a data model and sync later; Tatva is redesigned around this app afterwards. | One model across web and Android avoids two diverging apps. |
| Credentials | Build an in-house zero-knowledge vault, gated by a crypto spec and security review. | Chosen for control; the gate keeps real secrets out until it is proven. |
| Vault scope | Passwords, SSH keys, recovery codes. API keys and TOTP seeds out. | TOTP seeds next to passwords weaken two-factor. |
| Recovery | Printed emergency kit with a random recovery key that can also unlock the vault. | One forgotten password is not fatal; the key can be rotated if exposed. |
| Passwords | No app login (changed 2026-12-06, ADR 0004). The vault has its own master password and auto-locks. | The server never sees the master password. |
| Main store | FastAPI + PostgreSQL on the laptop, bound to 127.0.0.1, auto-start at login, serving the web app. | Uses existing Postgres and known stack; one thing to start. |
| Server visibility | Server reads work items and sessions; only the vault is end-to-end encrypted. | Keeps sync, conflicts and reports simple. |
| Backups | Encrypted, versioned snapshots to two or more Google Drive accounts. Daily plus a Back up now button. Keep 14 daily and 6 monthly per account. Restore tested in v1. Readable JSON/CSV export on demand. | Directly fixes the Obsidian loss: no versioned backups. |
| Conflicts | Latest write wins for the whole record; stale writes refused by version number; vault items keep value history. | One laptop makes real conflicts rare; history protects passwords. |
| Devices | Desktop browser only in v1. | Tatva becomes the phone client later. |
| Users | Only Maharshi, ever. | Sharing would change the vault cryptography completely. |
| Frontend | React + TypeScript single-page app built with Vite, served by FastAPI. | Known stack; vault needs real client-side crypto. |
| Work items | User-managed contexts contain projects; projects contain tasks; tasks can wait in an inbox. | Contexts change (new clients); quick capture without filing. |
| Task fields | Statuses: to do, in progress, waiting, done. A due date only, no planned date. | Waiting separates blocked work from unstarted work. |
| Study timer | One session = one timed block. Countdown or stopwatch chosen each time. Recorded against a managed subject. Pause allowed, paused time excluded, pause count kept. Countdown runs into overtime. Optional note. | Planned vs actual time stays honest. |
| Reports | Daily totals per subject, weekly planned vs actual, heatmap, trends. | Charts come last in the build order. |

## v1 milestones

v1 is six small milestones and one security gate; backup and restore come straight after work items because real data lands in M1.

&#91;embedded content: v1 build order · 6 milestones, 1 gate\]

No milestone adds code, settings or modules before the feature that uses them. The study timer and the vault get their own requirements and data model before their milestones start.

## M1 requirements: work items

M1 is done when Maharshi uses it daily instead of his current tool. The open questions were answered on 2026-12-07 (ADR 0006).

### Functional

1. Contexts
   1. Create, rename and archive contexts. Seeded with personal, dentsu, freelance and LLP.
   2. Names are unique, ignoring case, among non-deleted contexts.
2. Projects
   1. Create, rename, edit notes and archive a project inside a context.
   2. Move a project to another context.
   3. Archiving is refused while the project has open tasks; the message says how many. Archiving a context is refused while it has active projects.
3. Tasks
   1. Capture a task with only a title; it lands in the inbox.
   2. File an inbox task into a project, or create it inside a project directly.
   3. Edit title, notes, status and due date.
   4. Statuses: to do, in progress, waiting, done. Moving to done records the completion time; reopening clears it.
   5. Delete is a soft delete.
   6. An inbox task has no context until it is filed.
   7. A waiting task can carry a short "waiting on" note.
   8. Lists are in a manual order, changed by dragging (all views except Done today).
4. Views (confirmed 2026-12-07)
   1. Inbox: tasks not yet filed.
   2. Due: overdue and due today, grouped by context.
   3. Waiting: every task in waiting.
   4. Context and project pages listing their tasks by status.
   5. Done today: tasks completed today.

### Non-functional

1. Runs on 127.0.0.1 only; FastAPI serves the built web app; starts at Windows login.
2. No app login: the app opens without a password (changed 2026-12-06, ADR 0004).
3. Localhost hardening: Host header allow-list against DNS rebinding, cross-origin requests refused, `Origin` required on every write.
4. Strict Content Security Policy: same-origin scripts only, no inline scripts, no third-party scripts.
5. Every write carries the record's version; a stale version returns 409 Conflict and changes nothing.
6. Schema changes only through Alembic migrations.
7. No automated tests (changed 2026-12-06 at the owner's request). `npm run build` type-checks the frontend.
8. Timestamps stored in UTC; dates shown in Asia/Kolkata.

## M1 data model

Three tables carry M1; every row is sync-ready so Tatva can join later without a migration of the core shape.

&#91;embedded content: M1 data model · 3 tables + inbox\]

A task with no project is in the inbox; filing it sets `project_id`.

| Table | Column | Type | Rule |
| --- | --- | --- | --- |
| every table | id | uuid, primary key | UUIDv7: time-ordered, can be created on a device |
| every table | created\_at, updated\_at | timestamptz | UTC, not null |
| every table | version | integer | Starts at 1, +1 per write; a write with an older version is refused (409) |
| every table | deleted\_at | timestamptz, null | Soft delete; rows are never hard-deleted |
| context | name | text | Not empty; unique on lower(name) among rows not deleted |
| context | archived\_at | timestamptz, null | Archived contexts hidden from pickers |
| project | context\_id | uuid, foreign key | Required; on delete restrict |
| project | name | text | Unique on (context\_id, lower(name)) among rows not deleted |
| project | notes | text, null | Free text |
| project | archived\_at | timestamptz, null | Archived projects hidden from pickers |
| task | project\_id | uuid, foreign key, null | Null = inbox; on delete restrict |
| task | title | text | Not empty |
| task | notes | text, null | Free text |
| task | status | text | CHECK in (todo, in\_progress, waiting, done); default todo |
| task | due\_date | date, null | A calendar date in Asia/Kolkata, no time |
| task | completed\_at | timestamptz, null | CHECK: set exactly when status is done |
| task | waiting\_on | text, null | Who or what the task waits on; CHECK: null unless status is waiting |
| task | position | numeric | Manual order across all tasks; a move sets it to the midpoint of the new neighbours |

Status is text with a CHECK constraint rather than a PostgreSQL ENUM, because changing an ENUM's values in a migration is awkward. Two partial indexes support the views: task (project\_id, status) and task (due\_date) for open tasks, both skipping deleted rows.

Archiving a project is refused while it has open tasks, so none are hidden or moved as a side effect (ADR 0006).

## M3 requirements: study timer

Written on 2026-12-07, before M3 started (ADR 0008).

### Functional

1. Subjects
   1. Create, rename, archive and unarchive subjects. There are none to start with.
   2. Names are unique, ignoring case, among non-deleted subjects. Archiving is refused while a session for the subject is open.
2. Sessions
   1. Start a session for a subject, choosing a countdown (with its length in minutes) or a stopwatch each time.
   2. Pause and resume; paused time doesn't count, and the pauses are counted.
   3. A countdown runs on past zero into overtime. At zero the page beeps, shows a desktop notification if allowed, and puts the overtime in the tab title, once per session.
   4. Stop a session. Only one session can be open at a time, and it survives reloading or closing the page.
   5. Add or change a note, and change the subject, during or after a session.
   6. Trim a finished session to a shorter actual time; never extend it. Delete a session (soft); deleting an open one discards it.
   7. No hand-entered sessions.
3. Views
   1. The Study page: the start form or the open session, the sessions of a chosen day with that day's total, and the subjects.
   2. While a session is open, a small timer in the top bar of every page.

## M3 data model

Both tables have the sync-ready columns of every table (id, created\_at, updated\_at, version, deleted\_at).

| Table | Column | Type | Rule |
| --- | --- | --- | --- |
| subject | name | text | Not empty; unique on lower(name) among rows not deleted |
| subject | archived\_at | timestamptz, null | Archived subjects hidden from pickers |
| study\_session | subject\_id | uuid, foreign key | Required; on delete restrict |
| study\_session | mode | text | CHECK in (countdown, stopwatch) |
| study\_session | planned\_seconds | integer, null | CHECK: set, and positive, exactly when the mode is countdown |
| study\_session | started\_at | timestamptz | When the session started |
| study\_session | paused\_at | timestamptz, null | Set while paused; CHECK: null once ended |
| study\_session | paused\_seconds | integer | Total of finished pauses; default 0 |
| study\_session | pause\_count | integer | Default 0 |
| study\_session | ended\_at | timestamptz, null | Null while open; CHECK: not before started\_at |
| study\_session | note | text, null | Free text |

Actual time is ended\_at − started\_at − paused\_seconds and is not stored. A unique partial index on study\_session allows one open session (ended\_at and deleted\_at both null).

## M4 requirements: reports

Written on 2026-12-07, before M4 started (ADR 0009). Study time only; tables now, charts in the next milestone.

1. A Reports page showing one week at a time, Sunday to Saturday in Asia/Kolkata, with buttons for the previous, next and current week.
2. Planned vs actual, per subject and in total: planned (the week's countdown lengths), the time studied in those countdowns (overtime included), the difference and the percentage. Stopwatch time in its own column, and the total studied.
3. Daily totals: one row per subject, one column per day, with day totals and week totals.
4. A session counts on the day it started; an open session counts with its time so far; deleted sessions don't count; archived subjects still count.
5. No new tables: reports are computed from study sessions on request.

## M5 requirements: charts

Written on 2026-12-07, before M5 started (ADR 0010). On the Reports page, below the weekly tables.

1. A heatmap of study time per day for the last 12 months (53 Sunday-to-Saturday weeks ending this week), with a subject picker and a scale legend.
2. Weekly trends over the last 12, 26 or 52 weeks, switchable: total studied per week; planned vs studied per week; time per subject per week (the top three subjects of the last 52 weeks, the rest as "Other").
3. Every chart has a hover tooltip, keyboard access to the same details, and a table view with every value.
4. No chart library: hand-written SVG. No new tables.

## Vault requirements

Written on 2026-12-07 with the crypto spec, `docs/vault-crypto-spec.md`, which holds the cryptography and the data model. The vault is built only after the spec is signed off, and holds test data only until a security review of the implementation is signed off too (ADR 0001).

1. Setup: choose a master password (at least 16 characters, typed twice). The app shows the recovery key once, with the printable emergency kit, and asks for confirmation that it was printed or written down.
2. Unlock with the master password or the recovery key. After a recovery unlock, a new master password must be set first.
3. Items: passwords (title, username, password, URL, notes), SSH keys (title, private key, public key, passphrase, notes) and recovery codes (title, service, codes, notes). Create, edit and delete (soft); see an item's earlier values.
4. Search items by title, username or service, in the browser after unlocking.
5. Show or hide secret fields; copy a field to the clipboard. The clipboard is not cleared automatically.
6. Lock with a button, after 60 minutes without use, and whenever the page reloads.
7. Change the master password, rotate the recovery key (with a new kit), and rotate the vault key.
8. A printable emergency kit: the recovery key, the backup key, and steps for restoring on a new laptop.
9. Until the gate opens, the vault page shows that it holds test data only.

Not in the first version, by the owner's choice: a password generator, clipboard clearing, CSV import. Out of scope (ADR 0001): API keys, TOTP seeds, sharing.

## ADRs to record

Each becomes a short file in `docs/decisions/` (context, decision, consequences) in M0, before the code it governs.

| ADR | Decision | Lands with |
| --- | --- | --- |
| 0001 | Build an in-house zero-knowledge vault, behind a spec and review gate | Gate |
| 0002 | Local deployment: FastAPI + PostgreSQL on 127.0.0.1, serving the SPA, auto-start | M0 |
| 0003 | Frontend: React + TypeScript + Vite SPA, minimal pinned dependencies | M0 |
| 0004 | Auth: no app login; the vault has its own master password | M0 |
| 0005 | Sync-ready records and conflict policy: client-generatable UUIDs, versions, soft deletes, whole-record latest-wins | M1 |
| 0006 | Work-item model: contexts, projects, tasks, inbox | M1 |
| 0007 | Backups: encrypted versioned snapshots to several Drive accounts, retention 14 daily / 6 monthly, tested restore | M2 |
| 0008 | Study timer: sessions recorded on the server, one at a time; planned = countdown length | M3 |
| 0009 | Reports: weekly study tables computed on request; week Sunday to Saturday | M4 |
| 0010 | Charts: hand-written SVG; a 12-month heatmap and three weekly trends | M5 |

## Open questions

For M1 (needed before the first migration):

- [x] Does an inbox task carry an optional context, or none until it is filed? None until it is filed.
- [x] Is manual drag-to-reorder needed, or is sorting by status, due date and creation enough? Drag to reorder.
- [x] Does a waiting task get a short "waiting on" note (who or what)? Yes, optional.
- [x] Are the proposed views right? Yes: Inbox, Due, Waiting, Done today, and the context and project pages.
- [ ] App name and repository name.

For later milestones:

- [x] M2: Drive scope `drive.file` (backups visible in a Drive folder) or `drive.appdata` (hidden app folder)? `drive.file`, uploaded by the app through the Drive API (ADR 0007).
- [x] M2: where the unattended backup key lives on the laptop (Windows DPAPI or Credential Manager) and how it appears in the emergency kit? A DPAPI-encrypted file; the Backups page shows it on demand for the kit (ADR 0007).
