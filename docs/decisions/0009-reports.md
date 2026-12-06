# 0009. Reports: weekly study tables computed on request

Status: Accepted, 2026-12-07. Lands with M4. Charts (the heatmap and trends) are the next milestone.

## Context

The requirements ask for daily totals per subject, weekly planned vs actual, a heatmap and trends, with charts last in the build order. Planned time is a countdown's length, and actual time is computed from each session, never stored (ADR 0008). The data is one person's study sessions, a few a day.

## Decision

- **Tables first.** M4 builds two weekly tables: planned vs actual per subject, and daily totals per subject. The heatmap and trends follow as charts in the next milestone.
- **Computed on request.** `GET /api/reports/week` reads that week's sessions and adds them up on the server. Nothing is stored or cached, so a trimmed, edited or deleted session changes the report at once.
- **The week** runs Sunday to Saturday in Asia/Kolkata. A session counts on the day it started (ADR 0008).
- **Planned vs actual.** Planned is the sum of the week's countdown lengths. It is compared with the time studied in those same countdown sessions, overtime included and pauses excluded. Stopwatch time is shown in its own column and in the totals, never against the plan.
- An open session counts with its time so far. Deleted sessions don't count. Sessions of archived subjects still count, so past weeks stay as they were.
- Reports cover study time only. Tasks keep their own views.

## Consequences

- No migration and no new table: reports are only queries.
- A week's numbers can change after the fact, but only through the edits ADR 0008 allows (subject, trim, delete), never by adding time.
- If reports ever span many years and become slow, a summary table or an index on `study_session.started_at` can be added then.
