# SecureVault

> **Pre-release:** SecureVault has not been independently audited. Keep a copy of anything you store in it somewhere else until it has been.

SecureVault is an offline password manager for developers. It keeps website logins, API keys, database credentials and other secrets in one encrypted file on your computer. There is no account, no server and no sync. The app never touches the network.

## What it does

- **Credentials** of five kinds: websites, applications, API keys, databases and other secrets. Search across names and non-secret fields, and filter by kind.
- **Reveal and Copy** without retyping your password. Copy happens in the app's main process, so secrets never pass through the UI, and the clipboard clears itself after 30 seconds.
- **Password generator** for random characters or word passphrases (EFF word list).
- **Recovery codes:** 8 one-time codes that unlock the vault if you forget the master password.
- **Activity log** of unlocks, failed unlocks, reveals, copies and changes. It records what happened, never secret values.
- **Import** CSV exports from Chrome, Edge, Firefox, Bitwarden and KeePassXC.
- **Backup and restore:** a backup is an encrypted copy of the vault that opens on any computer with its master password. It is also how you move to a new computer.
- **Auto-lock** after 5 minutes without input, when the screen locks, when the computer sleeps and when you close the window.

Not included yet: browser autofill, sync, TOTP codes, a command-line tool and an SSH agent. See [docs/research/ssh-agent.md](docs/research/ssh-agent.md) for SSH.

## How it works

```mermaid
flowchart LR
    R["UI (sandboxed renderer)<br/>app://securevault"] -->|"preload bridge<br/>one IPC channel per call"| M["Main process<br/>vault code"]
    M --> F[("vault.securevault<br/>SQLite, encrypted rows")]
    M --> C[Clipboard]
```

- The vault code runs in Electron's main process and uses only Electron's built-in `node:crypto` and `node:sqlite`. There are no runtime dependencies.
- A random 32-byte **vault key** encrypts every credential, including its name and kind, with AES-256-GCM.
- The vault key is stored only in wrapped form, in **key slots**: one wrapped with a key derived from your master password (scrypt, N=2^17, 128 MiB), and one for each recovery code (scrypt, N=2^15; the codes carry 80 random bits).
- The vault key exists in memory only while the vault is unlocked.
- The UI loads from a private `app://` scheme with a strict Content Security Policy. Every network request is blocked. The UI reaches the vault only through a preload bridge, whose calls are checked for sender and argument shape.

The design decisions are in [docs/adr](docs/adr), and the security model and its limits are in [SECURITY.md](SECURITY.md). [GLOSSARY.md](GLOSSARY.md) defines the terms the app and code use.

## Develop

Requirements: Node 24 or later.

```bash
npm install
npm start          # build and launch the app
npm test           # vault, import, IPC, generator and shell tests
npm run typecheck
```

The vault file lives in the app's user-data folder: `%APPDATA%\SecureVault` on Windows, `~/Library/Application Support/SecureVault` on macOS and `~/.config/SecureVault` on Linux. To try the app without touching your real vault, run `npx electron . --user-data-dir=<some empty folder>` after `npm run build`.

## Package

```bash
npm run dist       # installers for the current OS, in release/
npm run dist:dir   # unpacked app only, faster for local checks
```

Builds are unsigned. See [docs/research/desktop-installers.md](docs/research/desktop-installers.md) for signing and distribution.

## Repository layout

- `src/main/`: Electron main process. `vault/` holds the vault itself (crypto, storage, import) and has no Electron dependency.
- `src/preload/`: the bridge between the UI and the main process.
- `src/renderer/`: the React UI.
- `src/shared/`: types and credential definitions shared by both sides.
- `test/`: Vitest suites, run against real SQLite files in temporary folders.

## Licence

Not chosen yet. SecureVault is meant to be open source; until a licence is added, the default copyright rules apply.

Bundled fonts: Atkinson Hyperlegible Next and Mono, under the SIL Open Font License ([src/renderer/fonts/OFL.txt](src/renderer/fonts/OFL.txt)). The passphrase word list is the EFF large word list, CC BY 3.0 US.
