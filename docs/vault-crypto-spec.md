# Vault crypto spec (v1)

| | |
| --- | --- |
| Status | Draft, written 2026-12-07. Awaiting the owner's sign-off. |
| Governs | The vault (ADR 0001), its master password (ADR 0004), and the vault tables in backups (ADR 0007). |
| Gate | No real secret goes into the vault until this spec **and** a security review of the implementation are both signed off (ADR 0001). The reviewer has not been chosen; until then the vault holds test data only. |

## 1. Goal

The vault stores passwords, SSH keys and recovery codes for one person. Items are encrypted and decrypted only in the browser. The server, the database, the backups and the Google Drive copies hold only ciphertext, and nothing the server stores can decrypt it. The master password or the recovery key unlocks the vault; both stay in the browser.

## 2. Threat model

**Protected against**, because only ciphertext and wrapped keys leave the browser:

- someone who reads the PostgreSQL database or its files;
- someone with access to a Google Drive account that holds backups (who would also need the backup key, ADR 0007);
- a backup file or a pre-restore safety copy that is copied or stolen;
- another Windows account on the laptop, which can reach the API because the app has no login (ADR 0004).

**Not protected against:**

- **Someone at the laptop while the vault is unlocked.** It stays unlocked until an hour without use (section 9), and the app itself has no login.
- **Malware on the laptop, or a malicious browser extension**, which can read the page while the vault is unlocked or capture the master password as it is typed.
- **Changed app code.** The server sends the page's JavaScript. Anyone who can change the files in `frontend/dist` can make the next unlock send the master password elsewhere. The strict CSP (no inline or third-party scripts) limits injection, not a rewritten file.
- **A weak master password.** Anyone holding a copy of the keyring can guess passwords offline at the cost of PBKDF2 (section 4). Section 5 sets the minimum.
- **A dishonest server.** The server is the owner's own laptop, so integrity against it is limited: it could replay an older ciphertext of an item, or withhold changes. Each ciphertext is bound to its item, so it cannot be moved to another item (section 7).
- **Copied secrets.** A copied password sits on the clipboard, and in Windows' clipboard history (Win+V) if that is on, until something replaces it. The app does not clear the clipboard; the owner chose not to have that feature.

## 3. Keys

| Key | What it is | Where it lives |
| --- | --- | --- |
| **Vault key** | 256-bit AES-GCM key, random (Web Crypto `generateKey`). Encrypts every item and every history entry. | Only in the unlocked tab's memory, as a non-extractable `CryptoKey`. Stored on the server only wrapped, twice. |
| **Password key** | 256-bit AES-GCM key derived from the master password with PBKDF2 (section 4). Wraps the vault key. | Derived when needed; never stored. |
| **Recovery key** | 256 random bits (Web Crypto `getRandomValues`), shown as 13 groups of four base32 characters. | Only on the printed emergency kit. The app shows it once, when it is created or rotated, and cannot show it again. |
| **Recovery wrapping key** | 256-bit AES-GCM key derived from the recovery key with HKDF-SHA256. Wraps the vault key. | Derived when needed; never stored. |

Each vault key generation has a random `key_id` (a UUID). Every wrapped key and every ciphertext records the `key_id` it belongs to.

## 4. Algorithms and parameters

All cryptography uses the browser's Web Crypto API (`crypto.subtle`). There is no cryptography library and no WebAssembly, so the CSP stays unchanged.

| Purpose | Algorithm | Parameters |
| --- | --- | --- |
| Master password → password key | PBKDF2-HMAC-SHA256 | 600,000 iterations (OWASP's 2023 figure); 16-byte random salt; password normalised to Unicode NFKC, then UTF-8 |
| Recovery key → recovery wrapping key | HKDF-SHA256 | 16-byte random salt; info `"vault recovery key v1"` |
| Wrapping the vault key | AES-256-GCM (`wrapKey` with the raw format) | 12-byte random nonce; additional data `"vault key:password:" + key_id` or `"vault key:recovery:" + key_id` |
| Encrypting items and history | AES-256-GCM | 12-byte random nonce per encryption; additional data `"vault item:" + item id` |

The iteration count is stored in the keyring, not built into the code. If a later version raises it, the next unlock re-derives the password key and re-wraps the vault key.

**Byte formats.** A wrapped key is the 12-byte nonce, then the ciphertext with its 16-byte tag. An item or history ciphertext is a format byte (`0x01`), the 12-byte nonce, then the ciphertext with its tag. The plaintext is UTF-8 JSON.

## 5. Setting up the vault

1. The owner chooses a master password of **at least 16 characters**; a passphrase of four or more random words is suggested. The page asks for it twice. It is not the backup key and must not be reused anywhere.
2. The browser generates the vault key (extractable only for this step), a `key_id`, a password salt, a recovery key and a recovery salt.
3. It derives the password key and the recovery wrapping key, and wraps the vault key with each.
4. It sends the keyring to the server: the KDF name and iteration count, both salts, both wrapped keys and the `key_id`. The master password, the recovery key and the vault key are never sent.
5. It shows the recovery key once, with the printable emergency kit (section 11), and asks the owner to confirm the kit has been printed or written down before going on.
6. The server refuses a second setup while a keyring exists.

## 6. Unlocking

- **With the master password:** fetch the keyring, derive the password key, and unwrap the vault key as non-extractable, for encrypt and decrypt only. If AES-GCM rejects the tag, the password is wrong; the page says so and nothing else.
- **With the recovery key:** the same, using the recovery wrapping key. After a recovery unlock the page requires a new master password (section 8) before anything else, because the old one is presumed lost.

Wrong attempts are not rate-limited. Only the browser can check a guess, and a guess costs a full PBKDF2 run.

## 7. Items

An item's plaintext is a JSON object holding everything about it, including its type and title:

| Type | Fields |
| --- | --- |
| `password` | title, username, password, url, notes |
| `ssh_key` | title, private key, public key, passphrase, notes |
| `recovery_codes` | title, service, codes (a list), notes |

The server sees no field, not even the type or title. Search and sorting happen in the browser after unlocking.

The additional data binds each ciphertext to its item id. A ciphertext copied onto another item fails to decrypt, and the page reports that item as damaged rather than showing another item's data.

Every write sends the item's `version` and gets 409 if it is stale (ADR 0005). The page then reloads the item and asks the owner to redo the change.

## 8. Changing keys

- **New master password:** unlock, unwrap the vault key as extractable for this step only, derive a new password key with a new salt, re-wrap, and replace the password wrap. The recovery wrap and the items are untouched.
- **New recovery key** (for example, if the kit is lost or seen): unlock, generate a new recovery key and salt, re-wrap, replace the recovery wrap, and print a new kit. The old kit stops working.
- **New vault key** (if the vault key or an old wrap may be exposed): unlock, generate a new vault key and `key_id`, decrypt and re-encrypt every item and every history entry in the browser, wrap the new key with both wrapping keys, and send everything in one request. The server applies it in one transaction, or not at all.

## 9. Auto-lock and memory

- The vault locks after **60 minutes with no pointer or keyboard activity in the app** (the owner's choice), when the owner clicks **Lock**, and whenever the page reloads or closes.
- Locking drops the vault key and all decrypted items from the page's state. The vault key is never written to `localStorage`, `sessionStorage`, IndexedDB or cookies.
- JavaScript cannot wipe memory. Decrypted strings stay in memory until the garbage collector reclaims them, which is why the threat model excludes malware on the laptop.

## 10. Value history

Each change to an item first copies the item's current ciphertext into `vault_item_history` (ADR 0001, ADR 0005). Deleting an item is a soft delete and keeps its history. History entries use the same vault key and additional data, and can be decrypted and shown after unlocking. A vault key rotation re-encrypts them too.

## 11. Backups and the emergency kit

- The vault tables go into every backup as stored: ciphertext, wrapped keys, salts and parameters. Restoring brings the vault back, and reading it still needs the master password or the recovery key. The backup key adds a second layer on top (ADR 0007).
- **The emergency kit** is one printable page with the vault recovery key, the backup key (ADR 0007), and short steps for restoring on a new laptop. The page builds it in the browser. The recovery key can be printed only when it is created or rotated, so printing a new kit later means rotating the recovery key.

## 12. What the server and the backups can see

- The number of items and history entries, their ids, when each was created, changed or deleted, and their sizes.
- The keyring's salts, iteration count, wrapped keys and `key_id`.
- Nothing else: no titles, types, usernames, URLs or secrets.

## 13. Data model

All three tables follow ADR 0005: a UUIDv7 `id`, `created_at`, `updated_at`, `version` and `deleted_at`.

| Table | Column | Type | Rule |
| --- | --- | --- | --- |
| vault_keyring | key_id | uuid | The current vault key generation |
| vault_keyring | kdf | text | CHECK in (pbkdf2-sha256) |
| vault_keyring | kdf_iterations | integer | CHECK ≥ 600000 |
| vault_keyring | password_salt, recovery_salt | bytea | 16 bytes each |
| vault_keyring | password_wrapped_key, recovery_wrapped_key | bytea | Nonce, then ciphertext and tag |
| vault_item | key_id | uuid | The vault key generation that encrypted it |
| vault_item | ciphertext | bytea | Format byte, nonce, then ciphertext and tag |
| vault_item_history | item_id | uuid, foreign key | The item; on delete restrict |
| vault_item_history | key_id, ciphertext | uuid, bytea | As in vault_item: the value before a change |

A unique partial index allows one keyring that is not deleted. Backups add all three tables, with an `UPGRADES` entry so older snapshots still restore (ADR 0007).

## 14. Checks the implementation must pass

The review checks these:

1. The master password, the recovery key and the unwrapped vault key never appear in a request, a response, the server log or browser storage.
2. Every ciphertext uses a fresh random nonce, and none is reused with the same key.
3. A wrong master password or recovery key is reported, and nothing else changes.
4. A ciphertext moved to another item, or changed by one byte, is reported as damaged.
5. A restored backup unlocks with the same master password and with the recovery key.
6. Changing the master password, rotating the recovery key and rotating the vault key each leave every item readable, and the old password or old kit stops working.
7. The vault locks after 60 minutes without use and on reload, and the decrypted items leave the page's state.
8. Until both sign-offs, the vault page shows that it holds test data only.

## 15. For the security review

- Is PBKDF2 at 600,000 iterations, with a 16-character minimum, enough here, or should the vault use Argon2id despite its WebAssembly dependency and the looser CSP it needs?
- Is binding the additional data to the item id enough, or should it also bind the version, to stop a dishonest server replaying old values?
- Is a 60-minute auto-lock acceptable, given that the app has no login?

## Sign-off

| | By | Date |
| --- | --- | --- |
| Spec | | |
| Security review of the implementation | | |
