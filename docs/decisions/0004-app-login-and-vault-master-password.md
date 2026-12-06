# 0004. Auth: no app login; the vault has its own master password

Status: Accepted, 2026-12-06. Changed 2026-12-06: the app login that M0 built (an Argon2id-hashed password, session cookies and per-session CSRF tokens) was removed at the owner's request, and the app now opens without a password. The vault master password is unchanged.

## Context

The server reads work items and study sessions in the clear; only the vault is end-to-end encrypted (ADR 0001). The server listens only on 127.0.0.1 (ADR 0002), on a laptop used by one person. Typing a password just to open the app was more friction than it was worth.

## Decision

- **No app login.** The app and its API open without a password. There are no sessions, session cookies or CSRF tokens.
- **Protection from other websites stays.** Web pages open in the same browser can still send requests to `127.0.0.1`. The server accepts only allow-listed Host headers (against DNS rebinding), refuses any `/api` request that the browser marks as cross-site or same-site or whose `Origin` is not the server's own, and requires an `Origin` header on every `/api` write. None of this depends on a login.
- **GET never changes data.** Writes use POST, PUT, PATCH or DELETE, so the `Origin` requirement covers every write.
- **The vault master password** unlocks the vault in the browser and is never sent to the server (ADR 0001). It is the app's only password. The vault locks after 60 minutes without use, and on reload (`docs/vault-crypto-spec.md`).

## Consequences

- Any program running on the laptop, under any Windows account, can read and change work items and study sessions through the API. The Windows sign-in is the only gate. Vault items stay safe because the server holds only their ciphertext.
- Cross-site writes are refused by the `Origin` checks alone, because a browser does not let a page forge `Origin`. There is no CSRF token as a second layer.
- Migration 0002 drops the `app_login` and `app_session` tables that migration 0001 created.
- To bring a login back, restore the M0 implementation from git history (commit 761c55c) and reverse this change.
