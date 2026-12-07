# Security

## What SecureVault protects against

| Threat | Protected? | How |
| --- | --- | --- |
| Someone copies the vault file or a backup | Yes, if the master password is strong | Every credential, including its name, is encrypted with AES-256-GCM. The key is wrapped by scrypt from the master password (128 MiB per guess). |
| Someone tampers with the vault file | Detected | GCM authenticates every row and binds it to its row id and vault id. Swapped or edited rows fail to decrypt. Key-derivation settings in the file are bounds-checked, so they cannot be lowered to make guessing cheap. |
| Someone uses the computer while the vault is unlocked | Partly | Auto-lock after 5 idle minutes, on screen lock, on sleep and on quit. Reveal and Copy do not ask for the password again; the auto-lock is the defence. |
| A web page or network attacker | Yes | The app opens no port and makes no network requests. The UI loads only from `app://securevault`, with a strict CSP, sandboxing and context isolation. Navigation and new windows are blocked. |
| A bug in the UI (renderer) | Limited | The UI holds no keys. It reaches the vault only through the preload bridge, which checks each call's sender and argument shape. A compromised UI could still ask to reveal secrets while the vault is unlocked. |
| Malware running as your user | **No** | It can read memory, log keystrokes, or read the clipboard. No password manager can fully defend against this. |
| A forgotten master password | Recovery codes only | Each of the 8 codes unlocks the vault once. Without the password or a code, the vault cannot be opened, by design. |

## Details

- **Vault key:** 32 random bytes, generated when the vault is created. It never changes; changing the master password re-wraps it.
- **Key slots:** one for the master password (scrypt N=2^17, r=8, p=1) and one per recovery code (scrypt N=2^15, r=8, p=1). Recovery codes are 16 characters from a 32-letter alphabet, 80 bits of randomness, so the lighter work factor is still far out of reach. A used code's slot is deleted.
- **Ciphertext format:** version byte, 12-byte random IV, ciphertext, 16-byte tag. The authenticated context names the purpose and row, so a value cannot be moved to another row.
- **On disk:** one SQLite file with owner-only permissions (on macOS and Linux) and `secure_delete` on. Only the activity log is stored unencrypted, because failed unlocks must be recorded while the vault is locked. It holds event types, times and credential ids, never names or values.
- **In memory:** the vault key is wiped on lock. JavaScript strings, such as a password you typed or a revealed value, cannot be wiped reliably and live until garbage collection.
- **Clipboard:** copied values are cleared after 30 seconds if the clipboard still holds them. Clipboard history tools (such as Windows clipboard history) may keep their own copy.
- **Electron hardening:** sandboxed renderer, context isolation, no Node integration, no web permissions granted, DevTools disabled in packaged builds, and fuses that disable `RunAsNode`, `NODE_OPTIONS` and `--inspect`, enable asar integrity, and load the app only from its asar.

## Known limits

- Not independently audited.
- Unsigned builds: your OS cannot confirm the app came from this project.
- No key rotation: the vault key is fixed for the life of the vault.
- A backup opens with the master password that was current when it was saved. Changing the password does not change existing backups.

## Reporting a vulnerability

Please do not open a public issue. Use a private GitHub Security Advisory on this repository, with steps to reproduce, the impact and the version.
