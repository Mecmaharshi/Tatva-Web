# 0006. Work-item model: contexts, projects, tasks and an inbox

Status: Accepted, 2026-12-06. Lands with M1. The open questions below must be answered, and this record updated, before the first M1 migration.

## Context

Work items get lost across contexts (personal, dentsu, freelance, LLP). The set of contexts changes, for example when a new client arrives, so it cannot be fixed in code. Capturing a task must be quick, without first deciding where it belongs.

## Decision

- Three tables, all following ADR 0005: `context`, `project` and `task`.
- Contexts are managed by the user: created, renamed and archived. They start with personal, dentsu, freelance and LLP. Names are unique, ignoring case, among contexts that are not deleted.
- A project belongs to one context and can be moved to another. Project names are unique, ignoring case, within their context.
- A task belongs to at most one project. A task with no project is in the inbox, and filing it sets `project_id`.
- Task statuses are `todo`, `in_progress`, `waiting` and `done`. Waiting separates blocked work from work not yet started. Moving a task to done records `completed_at`, and reopening it clears that time; a CHECK constraint keeps `completed_at` set exactly when the status is done.
- A task has a due date (a calendar date in Asia/Kolkata, with no time) and no planned date.
- Archived contexts and projects are hidden from pickers. Foreign keys use `ON DELETE RESTRICT`.

## Consequences

- Capturing a task needs only a title. Filing it is a separate step.
- A new context needs no code change.
- Rows are only ever soft-deleted, so `ON DELETE RESTRICT` is a safety net against accidental hard deletes. What soft-deleting or archiving a project does to its tasks is still open (below).
- Two partial indexes, on task (`project_id`, `status`) and task (`due_date`), cover open tasks and skip deleted rows, to support the views.

## Open questions

- What happens to a project's open tasks when the project is deleted or archived?
- Does an inbox task carry an optional context, or none until it is filed?
- Is manual drag-to-reorder needed, or is sorting by status, due date and creation enough?
- Does a waiting task get a short "waiting on" note (who or what)?
- Are the proposed views right: Inbox, Due, Waiting, the context and project pages, and Done today?
