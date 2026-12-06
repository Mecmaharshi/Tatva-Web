# Architecture decision records

Each record is a short file with a context, a decision and its consequences. A record is written before the code it governs. To change a decision, edit its record and note the change, or replace it with a new record that names the one it supersedes.

| ADR | Decision | Lands with |
| --- | --- | --- |
| [0001](0001-in-house-zero-knowledge-vault.md) | An in-house zero-knowledge vault, behind a spec and review gate | Gate |
| [0002](0002-local-deployment.md) | Local deployment: FastAPI and PostgreSQL on 127.0.0.1, serving the web app, started at login | M0 |
| [0003](0003-frontend-stack.md) | Frontend: React, TypeScript and Vite, with minimal pinned dependencies | M0 |
| [0004](0004-app-login-and-vault-master-password.md) | Auth: a separate app login password and vault master password | M0 |
| [0005](0005-sync-ready-records.md) | Sync-ready records and the conflict policy | M1 |
| [0006](0006-work-item-model.md) | Work-item model: contexts, projects, tasks and an inbox | M1 |
| [0007](0007-backups.md) | Backups: encrypted, versioned snapshots to several Google Drive accounts | M2 |
