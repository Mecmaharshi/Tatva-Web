# 0006. Work-item model: contexts, projects, tasks and an inbox

Status: Accepted, 2026-12-06. Lands with M1. The open questions were answered on 2026-12-07 and are folded into the decision below.

## Context

Work items get lost across contexts (personal, dentsu, freelance, LLP). The set of contexts changes, for example when a new client arrives, so it cannot be fixed in code. Capturing a task must be quick, without first deciding where it belongs.

## Decision

- Three tables, all following ADR 0005: `context`, `project` and `task`.
- Contexts are managed by the user: created, renamed, archived and unarchived. They start with personal, dentsu, freelance and LLP. Names are unique, ignoring case, among contexts that are not deleted.
- A project belongs to one context and can be moved to another. Project names are unique, ignoring case, within their context.
- Contexts and projects are archived, not deleted. Only tasks are deleted, and only softly.
- A task belongs to at most one project. A task with no project is in the inbox, and filing it sets `project_id`. An inbox task has no context; a filed task's context is its project's.
- Task statuses are `todo`, `in_progress`, `waiting` and `done`. Waiting separates blocked work from work not yet started. Moving a task to done records `completed_at`, and reopening it clears that time; a CHECK constraint keeps `completed_at` set exactly when the status is done.
- A waiting task can carry a short `waiting_on` note (who or what). A CHECK constraint keeps it empty unless the status is waiting, and the server clears it when a task leaves waiting.
- A task has a due date (a calendar date in Asia/Kolkata, with no time) and no planned date.
- **Archiving needs nothing left open.** Archiving a project is refused while it has open tasks (to do, in progress or waiting), with a message saying how many, so each is finished, moved or deleted first. Archiving a context is refused while it has projects that are not archived.
- **Nothing open lives in an archived place.** A task cannot be created in, filed into or reopened in an archived project. A project cannot be created in, moved to or unarchived in an archived context. Archived contexts and projects are hidden from pickers. Foreign keys use `ON DELETE RESTRICT`.
- **Manual order.** `task.position` (`numeric`) is one order across all tasks. Every task list except Done today shows its tasks in that order, and the user reorders them by dragging. A move rewrites only the moved task: its position becomes the exact midpoint of its new neighbours' positions, or one past the first or last task when it goes to an end. New tasks go to the end. Positions stay on the server; the client names the neighbours by id.
- **Views.** Inbox: open tasks with no project. Due: open tasks due today or earlier, grouped by context, with inbox tasks in their own group. Waiting: every waiting task. Done today: tasks completed since midnight in Asia/Kolkata, newest first. A context page: its active projects, and their open tasks grouped by status. A project page: all its tasks grouped by status.

## Consequences

- Capturing a task needs only a title. Filing it is a separate step.
- A new context needs no code change.
- No task disappears or moves as a side effect of archiving.
- Rows are only ever soft-deleted, so `ON DELETE RESTRICT` is a safety net against accidental hard deletes.
- Two partial indexes, on task (`project_id`, `status`) and task (`due_date`), cover open tasks and skip deleted rows, to support the views.
- Positions are never renumbered, so a move changes one row and one version. Each move at the same spot makes the midpoint about a third of a decimal digit longer, so even thousands of moves leave positions short enough for `numeric`.
- Dragging uses the browser's built-in drag and drop, so it needs no new dependency (ADR 0003). It works with a mouse only; there is no keyboard alternative yet.
