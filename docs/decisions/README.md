# Architecture decision records

Each record is a short file with a context, a decision and its consequences. A record is written before the code it governs. To change a decision, edit its record and note the change, or replace it with a new record that names the one it supersedes.

| ADR | Decision | Lands with |
| --- | --- | --- |
| [0001](0001-in-house-zero-knowledge-vault.md) | An in-house zero-knowledge vault, behind a spec and review gate | Gate |
| [0002](0002-local-deployment.md) | Local deployment: FastAPI and PostgreSQL on 127.0.0.1, serving the web app, started at login | M0 |
| [0003](0003-frontend-stack.md) | Frontend: React, TypeScript and Vite, with minimal pinned dependencies | M0 |
| [0004](0004-app-login-and-vault-master-password.md) | Auth: no app login; the vault has its own master password | M0 |
| [0005](0005-sync-ready-records.md) | Sync-ready records and the conflict policy | M1 |
| [0006](0006-work-item-model.md) | Work-item model: contexts, projects, tasks and an inbox | M1 |
| [0007](0007-backups.md) | Backups: encrypted, versioned snapshots to several Google Drive accounts | M2 |
| [0008](0008-study-timer.md) | Study timer: sessions recorded on the server, one at a time | M3 |
| [0009](0009-reports.md) | Reports: weekly study tables computed on request | M4 |
| [0010](0010-charts.md) | Charts: hand-written SVG, a study heatmap and three weekly trends | M5 |
| [0011](0011-visual-design.md) | Visual design: a bento Home, a glass dock, and the Midnight Iridescent look | After M5 |
