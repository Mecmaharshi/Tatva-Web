# 0005. Sync-ready records and the conflict policy

Status: Accepted, 2026-12-06. Lands with M1, in the first work-item migration.

## Context

Tatva (Android) will later sync with this app. If records are shaped for sync from the first migration, Tatva can join without changing the core shape of every table. v1 runs on one laptop, so real conflicts are rare. Passwords are the one kind of data where quietly losing an older value is unacceptable.

## Decision

Every synced table has these columns:

- `id`: a UUIDv7 primary key, which is time-ordered and can be generated on a device without asking the server.
- `created_at`, `updated_at`: `timestamptz`, in UTC, not null.
- `version`: an integer that starts at 1 and goes up by 1 on every write.
- `deleted_at`: `timestamptz`, null until the row is deleted. Rows are never hard-deleted.

Conflicts are handled like this:

- Every write carries the version the client last read. If that is not the current version, the server returns 409 Conflict and changes nothing.
- A write replaces the whole record: the latest write wins, and fields are never merged.
- Vault items also keep a history of their values (ADR 0001).

Related rules: enumerated values are `text` with a `CHECK` constraint rather than a PostgreSQL `ENUM`, because changing an ENUM's values in a migration is awkward. Uniqueness rules and indexes ignore deleted rows (partial indexes).

## Consequences

- Every query that lists or finds records leaves out deleted rows, and every update checks and increments `version` in the same statement.
- The frontend must handle a 409, for example by reloading the record before the user tries again.
- Tables only grow, because nothing is hard-deleted. At v1's scale this is acceptable.
- Tables that never sync, holding only the server's own state, are exempt.
- This decision fixes only the shape of records and the single-device rules. How Tatva sends changes made offline, and how deletes reach other devices, is decided when sync is designed.
