# SecureVault

> **Pre-release notice:** SecureVault is a security-focused portfolio project, not an independently audited password manager. Review the threat model and limitations before use, and do not store real secrets.

SecureVault is a single-user desktop credential vault. It is an Electron app that bundles a Go backend and a React UI. The backend runs locally as a sidecar process and stores your vault in a SQLite file on your own machine. There is no server to host, and no Docker or database to set up.

Credential payloads are encrypted with AES-256-GCM, and the encryption key is protected by your operating system's keychain.

## Current status

- Platforms: macOS, Windows, and Linux (built from source)
- Installers: not published yet. Packaging works locally, but builds are unsigned and there is no auto-update.
- Production use: not supported
- Release tag: none

## How it works

```mermaid
flowchart LR
    subgraph Electron
      M[Main process] -->|preload bridge| R[Sandboxed renderer: React UI]
    end
    M -->|spawn, key on stdin| G[Go sidecar on 127.0.0.1:random port]
    R -->|same-origin HTTP| G
    G --> S[(vault.db, SQLite)]
    M -->|safeStorage| K[OS keychain]
```

1. On first launch the app generates a random 32-byte key, wraps it with the OS keychain (macOS Keychain, Windows DPAPI, or GNOME Keyring/KWallet on Linux), and saves the wrapped key as `vault-key.bin`.
2. It starts the Go backend and passes the key over stdin, so the key never sits in an environment variable or on disk in plaintext.
3. The backend listens only on `127.0.0.1` at a random port, keeps data in `vault.db`, and serves the UI from the same origin.
4. When the app quits, the backend shuts down with it.

See [desktop/README.md](desktop/README.md) for the full design and Electron hardening, and [ADR 0002](docs/adr/0002-desktop-electron-sidecar.md) for the decision record.

## Repository layout

- `desktop/`: Electron shell (main process, preload, keystore, sidecar launcher) and packaging config
- `backend/`: Go API, run by the desktop app as a loopback sidecar with SQLite storage
- `frontend/`: React + TypeScript UI (Vite), bundled into the desktop app
- `docs/`: architecture, security design, threat model, privacy, and ADRs

## Run in development

Requirements: Node.js 20+ and Go 1.25+.

```bash
cd desktop
npm ci
npm run dev
```

`npm run dev` builds the Go sidecar and the React UI, then launches Electron. `make desktop` from the repository root does the same once dependencies are installed.

On Linux you need GNOME Keyring or KWallet running. Without one, SecureVault refuses to start rather than store the key with Chromium's weak fallback. For throwaway testing only, you can set `SECUREVAULT_ALLOW_WEAK_KEYSTORE=1`.

## Test

```bash
make test-desktop
```

This builds the sidecar and UI, then runs the desktop unit tests and an integration test against the real Go sidecar. The backend and frontend also have their own suites:

```bash
make test-backend     # go test -race ./...
make test-frontend    # Vitest component and security tests
```

## Build

```bash
cd desktop
npm run dist        # packages for the current OS into desktop/release/
npm run dist:dir    # unpacked app only, faster for local checks
```

`make desktop-dist` runs `npm run dist`. electron-builder produces a DMG and zip on macOS, an NSIS installer on Windows, and an AppImage and deb on Linux. These builds are **not code-signed or notarized**, so macOS Gatekeeper and Windows SmartScreen will warn when you open them. Signed installers and auto-update are planned but not done.

## Where your data and key live

Everything is stored in the OS user-data folder for SecureVault:

| OS | Folder |
| --- | --- |
| macOS | `~/Library/Application Support/SecureVault/` |
| Windows | `%APPDATA%\SecureVault\` |
| Linux | `~/.config/SecureVault/` |

The important files are:

- `vault.db` (plus `vault.db-wal` and `vault.db-shm` while the app is running): your encrypted credentials and metadata
- `vault-key.bin`: the vault encryption key, wrapped by the OS keychain

## Back up your vault

1. Quit SecureVault so the database is fully written to `vault.db`.
2. Copy the whole SecureVault folder above, at minimum `vault.db` and `vault-key.bin`. On Windows, also keep the `Local State` file in that folder, because the key that unwraps `vault-key.bin` depends on it.
3. Store the backup somewhere safe.

Know the limits of this backup:

- `vault-key.bin` can only be unwrapped by the **same OS user account on the same machine**. Restoring the folder onto a different computer, or after reinstalling the OS, will not open the vault.
- If you lose `vault-key.bin`, the vault cannot be decrypted. The app will not create a new key while `vault.db` exists, so it cannot silently overwrite your data.
- A portable recovery export that works on another machine is not available yet.

## Security model

- AES-256-GCM encryption of credential payloads, with a unique nonce per write
- Argon2id hashing of the account password
- hashed session tokens in an in-memory session, so closing the app logs you out
- masked list and detail views, with password re-authentication for Copy and View
- copied secrets cleared from the clipboard after 30 seconds
- a sandboxed renderer that can only talk to the local sidecar; all other network requests are blocked
- security audit events that never contain credential values

The app holds the key that decrypts your vault, so SecureVault is **not** a zero-knowledge design: anyone who can run code as your OS user can unlock it. See [architecture](docs/architecture.md), [security design](docs/security.md), [threat model](docs/threat-model.md), [privacy](docs/privacy.md), and [SECURITY.md](SECURITY.md).

## Limitations

- Malware running as your OS user can unwrap the key and read the vault.
- No encryption-key rotation or cross-machine recovery yet.
- Installers are unsigned and there is no auto-update.
- Audit records are application records, not cryptographically immutable logs.
