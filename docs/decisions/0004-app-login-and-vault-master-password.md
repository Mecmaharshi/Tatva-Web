# 0004. Auth: a separate app login password and vault master password

Status: Accepted, 2026-12-06. The app login lands with M0; the vault master password lands with the vault.

## Context

The server reads work items and study sessions in the clear; only the vault is end-to-end encrypted (ADR 0001). The app therefore needs a login the server can check, while the vault needs a secret the server never sees. With one password for both, the vault's secret would reach the server at every login. The server is reachable only from the laptop, by one person.

## Decision

- **Two passwords.** The app login password opens the app. The vault master password unlocks the vault in the browser and is never sent to the server. They are chosen separately.
- **App login password.** Only its Argon2id hash is stored, in a single-row table `app_login`, using argon2-cffi's default parameters. It is set or changed only from a terminal on the laptop (`python -m app.cli set-password`), never over HTTP. Changing it ends every session.
- **Sessions.** Logging in creates a random session token, sent as an `HttpOnly`, `SameSite=Strict` cookie. The server stores only the token's SHA-256 hash, in `app_session`. A session ends 12 hours after its last use, 7 days after login, or at logout, whichever comes first.
- **CSRF and cross-origin requests.** Each session has its own random CSRF token, returned by login and by `GET /api/auth/session`. Every authenticated request other than GET or HEAD must send it in the `X-CSRF-Token` header. On top of that, the server refuses any `/api` request that the browser marks as cross-site or same-site, or whose `Origin` is not the server's own, and every `/api` write must carry an `Origin` header.
- **Not synced.** `app_login` and `app_session` hold the laptop server's own state and never sync to Tatva. They do not follow the sync-ready conventions of ADR 0005, and ended sessions are deleted outright.

## Consequences

- There are two passwords to remember. A forgotten vault master password is covered by the recovery key (ADR 0001). A forgotten app login password is simply reset from a terminal on the laptop, which is the only place the server can be reached from.
- Every authenticated route uses one dependency, `require_login`, which checks the session and, for writes, the CSRF token. No route has to remember either check.
- Login attempts are not rate-limited. Argon2id makes each guess slow, and only software running on the laptop can reach the server.
- The vault's auto-lock timer is separate from the app session, and the vault spec sets it.
