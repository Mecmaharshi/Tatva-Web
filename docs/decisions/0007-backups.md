# 0007. Backups: encrypted, versioned snapshots to several Google Drive accounts

Status: Accepted, 2026-12-06. Lands with M2. The open questions below must be answered before M2 starts.

## Context

Data was lost before with Obsidian, because there were no versioned backups. Real data enters this app in M1, so backups follow straight away in M2. Backups leave the laptop, so whoever controls a Drive account must not be able to read them.

## Decision

- Snapshots are encrypted before upload and sent to two or more Google Drive accounts.
- A backup runs daily, and also on demand from a "Back up now" button.
- Each account keeps 14 daily and 6 monthly snapshots.
- Restoring is built and tested in v1, not left for later.
- A readable JSON or CSV export is available on demand.

## Consequences

- The daily backup runs with nobody present, so its encryption key must be stored on the laptop. The key must also appear in the emergency kit, so the backups can still be restored if the laptop is lost.
- Losing access to one Drive account, or one account's copies being damaged, does not lose the data.
- A backup counts only once a restore from it has been tested, as part of M2.

## Open questions

- Drive scope: `drive.file` (backups visible in a Drive folder) or `drive.appdata` (a hidden app folder)?
- Where does the backup key live on the laptop (Windows DPAPI or Credential Manager), and how does it appear in the emergency kit?
