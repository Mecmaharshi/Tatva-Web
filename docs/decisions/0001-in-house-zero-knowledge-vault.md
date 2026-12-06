# 0001. Build an in-house zero-knowledge vault, behind a spec and review gate

Status: Accepted, 2026-12-06. Governs the vault, which is built only after the gate is passed. The crypto spec was written on 2026-12-07 (`docs/vault-crypto-spec.md`) and awaits the owner's sign-off; the reviewer of the implementation is not yet chosen.

## Context

Credentials are scattered, and fast, safe credential lookup is one of v1's two measures of success. The vault will hold the most sensitive data in the app. An in-house vault was chosen for control over how secrets are stored and recovered, which makes its cryptography the riskiest part of the project.

## Decision

- The vault is built in-house and is end-to-end encrypted: items are encrypted and decrypted in the browser, and the server stores only ciphertext. The server never sees the vault master password or any key derived from it.
- Scope: passwords, SSH keys and recovery codes. API keys and TOTP seeds are out, because TOTP seeds stored next to passwords weaken two-factor authentication.
- The vault master password is the app's only password; the app itself opens without one (ADR 0004). The vault locks itself automatically.
- Recovery: a printed emergency kit holds a random recovery key that can also unlock the vault. The key can be rotated if it is exposed.
- Vault items keep a history of their values (ADR 0005).
- The vault serves one user only. Sharing is not supported.
- **Gate:** no real secret goes into the vault until a written crypto spec and a security review of the implementation are both signed off. Until then the vault holds test data only.

## Consequences

- Before the vault milestone starts, a crypto spec must cover key derivation, the encryption scheme, how the master password and the recovery key each unlock the vault, key rotation and auto-lock. The vault also gets its own requirements and data model.
- Losing both the master password and the recovery key means losing the vault's contents. By design, nothing on the server can decrypt them.
- Backups (ADR 0007) contain only vault ciphertext, so reading restored vault items still needs the master password or the recovery key.
- Adding sharing later would mean redesigning the vault's cryptography.
- The frontend must run real cryptography in the browser under a strict Content Security Policy (ADR 0003).
