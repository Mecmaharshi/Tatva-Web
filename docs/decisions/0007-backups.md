# 0007. Backups: encrypted, versioned snapshots to several Google Drive accounts

Status: Accepted, 2026-12-06. Lands with M2. The open questions were answered on 2026-12-07 and are folded into the decision below.

## Context

Data was lost before with Obsidian, because there were no versioned backups. Real data enters this app in M1, so backups follow straight away in M2. Backups leave the laptop, so whoever controls a Drive account must not be able to read them.

## Decision

- **What a snapshot holds.** Every row of the synced tables (`context`, `project`, `task`), soft-deleted rows included, as JSON with the database's schema revision, compressed with gzip. The server's own tables (`backup_account`, `backup_run`) are not backed up.
- **Encryption.** AES-256-GCM with a random 256-bit backup key, from the `cryptography` package. A file is a 13-byte header (a format marker, a version and the first 8 bytes of the key's SHA-256, so a restore can say "made with a different key"), a random 12-byte nonce and the ciphertext. The header is authenticated with the data.
- **The backup key** is created once in the app, or typed in from the emergency kit on a new laptop. It is stored in `backend/backup-key.dpapi`, encrypted with Windows DPAPI for the current Windows account, and is never overwritten. The Backups page shows it on demand, in groups of four base32 characters, to print or copy into the emergency kit.
- **Upload.** The app uploads through the Google Drive API to every connected account, into a visible folder named "Personal web app backups". It asks only for the `drive.file` scope, so it sees only files it created, and the files stay downloadable from Drive without the app. Accounts are connected with OAuth for a desktop app: a "Desktop app" client, PKCE, a single-use `state`, and Google's loopback redirect to `http://127.0.0.1:<port>`, which the server handles at `/`. Refresh tokens are stored in the database, encrypted with DPAPI. After each upload, the app compares Drive's MD5 checksum with the bytes it sent.
- **Schedule.** While the server runs, it checks a minute after starting and then every 30 minutes; each account with no successful backup yet today (Asia/Kolkata) gets one. "Back up now" backs up to every account at once.
- **Retention.** After each successful upload to an account, the app keeps that account's newest snapshot from each of the 14 most recent days that have one, and from each of the 6 most recent months that have one. It moves the rest to Drive's trash, which keeps them for 30 days. It never touches files whose names it did not create.
- **Restore.** A restore replaces every row of the synced tables with the snapshot's rows, in one transaction. The snapshot comes from an account's file list or from a file downloaded from Drive by hand. Before replacing anything, the app saves an encrypted copy of the current data in `backend/backups/`. This is the one place where synced rows are hard-deleted (ADR 0005). The snapshot's schema revision must equal the database's.
- **Test restore** runs the same restore in a transaction that is rolled back, and reports how many rows the snapshot holds.
- **Export.** `GET /api/export` downloads the same JSON, unencrypted and readable.
- `backup_account` and `backup_run` are the server's own state. They never sync and do not follow ADR 0005.

## Consequences

- Setup needs a Google Cloud project with the Drive API enabled and a "Desktop app" OAuth client, whose ID and secret go in `backend/.env` (README). The OAuth app must be published to production: in Testing, Google expires refresh tokens after 7 days. Production tokens expire after about six months without use, which daily backups prevent.
- Only this Windows account on this laptop can decrypt the key file and the Drive tokens. The emergency kit holds the only other copy of the key; losing both makes every backup unreadable.
- Backups run only while the server runs. Days with the laptop off have no backup.
- Anyone using the laptop can view the backup key, as they can view the data (ADR 0004).
- Losing access to one Drive account, or one account's copies being damaged, does not lose the data.
- A later migration that changes a backed-up table must also teach restore to read older snapshots; until then, a restore refuses a snapshot from another schema revision.
- `cryptography` (with `cffi` and `pycparser`) is a new dependency. Its compiled extension loads under this laptop's Application Control (checked on 2026-12-07).
