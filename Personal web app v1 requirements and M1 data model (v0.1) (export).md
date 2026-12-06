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
| Passwords | Separate app login password and vault master password; vault auto-locks. | The server never sees the master password. |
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

M1 is done when Maharshi uses it daily instead of his current tool. Items marked (proposed) are not yet confirmed.

### Functional

1. Contexts
   1. Create, rename and archive contexts. Seeded with personal, dentsu, freelance and LLP.
   2. Names are unique, ignoring case, among non-deleted contexts.
2. Projects
   1. Create, rename, edit notes and archive a project inside a context.
   2. Move a project to another context.
3. Tasks
   1. Capture a task with only a title; it lands in the inbox.
   2. File an inbox task into a project, or create it inside a project directly.
   3. Edit title, notes, status and due date.
   4. Statuses: to do, in progress, waiting, done. Moving to done records the completion time; reopening clears it.
   5. Delete is a soft delete.
4. Views (proposed)
   1. Inbox: tasks not yet filed.
   2. Due: overdue and due today, grouped by context.
   3. Waiting: every task in waiting.
   4. Context and project pages listing their tasks by status.
   5. Done today: tasks completed today.

### Non-functional

1. Runs on 127.0.0.1 only; FastAPI serves the built web app; starts at Windows login.
2. App login with an Argon2id-hashed password and an HttpOnly, SameSite=Strict session cookie.
3. Localhost hardening: Host header allow-list against DNS rebinding, CSRF protection, cross-origin requests refused.
4. Strict Content Security Policy: same-origin scripts only, no inline scripts, no third-party scripts.
5. Every write carries the record's version; a stale version returns 409 Conflict and changes nothing.
6. Schema changes only through Alembic migrations.
7. Tests: pytest for the API and migrations, Vitest for the frontend; tests run before every commit.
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

Status is text with a CHECK constraint rather than a PostgreSQL ENUM, because changing an ENUM's values in a migration is awkward. Two partial indexes support the views: task (project\_id, status) and task (due\_date) for open tasks, both skipping deleted rows.

One open question for this model: what happens to a project's open tasks when the project is deleted or archived.

## ADRs to record

Each becomes a short file in `docs/decisions/` (context, decision, consequences) in M0, before the code it governs.

| ADR | Decision | Lands with |
| --- | --- | --- |
| 0001 | Build an in-house zero-knowledge vault, behind a spec and review gate | Gate |
| 0002 | Local deployment: FastAPI + PostgreSQL on 127.0.0.1, serving the SPA, auto-start | M0 |
| 0003 | Frontend: React + TypeScript + Vite SPA, minimal pinned dependencies | M0 |
| 0004 | Auth: separate app login and vault master password | M0 |
| 0005 | Sync-ready records and conflict policy: client-generatable UUIDs, versions, soft deletes, whole-record latest-wins | M1 |
| 0006 | Work-item model: contexts, projects, tasks, inbox | M1 |
| 0007 | Backups: encrypted versioned snapshots to several Drive accounts, retention 14 daily / 6 monthly, tested restore | M2 |

## Open questions

For M1 (needed before the first migration):

- [ ] Does an inbox task carry an optional context, or none until it is filed?
- [ ] Is manual drag-to-reorder needed, or is sorting by status, due date and creation enough?
- [ ] Does a waiting task get a short "waiting on" note (who or what)?
- [ ] Are the proposed views right?
- [ ] App name and repository name.

For later milestones:

- [ ] M2: Drive scope `drive.file` (backups visible in a Drive folder) or `drive.appdata` (hidden app folder).
- [ ] M2: where the unattended backup key lives on the laptop (Windows DPAPI or Credential Manager) and how it appears in the emergency kit.
