# SecureVault Desktop

An Electron shell that runs SecureVault as a single-user desktop app. It bundles the
existing Go API as a local sidecar and the existing React UI; no Docker or PostgreSQL
is needed.

> The pre-release notice in the root README applies here too: do not store real secrets.

## How it works

```mermaid
flowchart LR
    subgraph Electron
      M[Main process] -->|preload bridge, 1 IPC call| R[Sandboxed renderer: React UI]
    end
    M -->|spawn, key on stdin| G[Go sidecar on 127.0.0.1:random]
    R -->|same-origin HTTP + HttpOnly cookie| G
    G --> S[(SQLite file in user data dir)]
    M -->|safeStorage| K[OS keychain]
```

1. On first launch the main process generates a random 32-byte key, wraps it with
   Electron `safeStorage` (macOS Keychain, Windows DPAPI, libsecret/KWallet on Linux),
   and writes the wrapped blob to `vault-key.bin` (mode 0600).
2. It starts `securevault-server` with `DESKTOP_MODE=true` and writes the key to the
   child's stdin, so the key never appears in an environment variable or on disk in
   plaintext.
3. In desktop mode the Go server binds to `127.0.0.1` on an OS-chosen port, stores data
   in `vault.db` (SQLite, mode 0600), serves the React build on the same origin, and
   prints `SECUREVAULT_READY http://127.0.0.1:<port>`.
4. The window loads that origin. When Electron exits (or crashes) the sidecar's stdin
   closes and it shuts down.

All existing server-side controls are unchanged: Argon2id passwords, AES-256-GCM
payload encryption, server-side hashed sessions, re-authentication for Copy/View, rate
limits, and audit events.

## Desktop hardening

| Control | Where |
| --- | --- |
| `contextIsolation`, `sandbox`, no `nodeIntegration`, no `webview` | `src/main.js` |
| Preload exposes only `isDesktop`, `platform`, `scheduleClipboardClear()` | `src/preload.js` |
| Navigation and redirects off the local origin are blocked; `window.open` denied (https links open in the system browser) | `src/security.js` |
| Every network request not to the local origin is cancelled (no telemetry, fonts, or exfiltration path) | `src/security.js` |
| All web permissions denied except clipboard write from the local origin | `src/security.js` |
| In-memory session partition: closing the app logs you out | `src/main.js` |
| Copied secrets are cleared from the clipboard after 30 s if still present | `src/main.js` |
| Single-instance lock (one process per database) | `src/main.js` |
| Sidecar rejects requests whose `Host` is not its own loopback address (DNS rebinding) | `backend/internal/middleware/host_guard.go` |
| Sidecar gets a minimal environment, binds to loopback only | `src/backend.js`, `backend/cmd/server/desktop.go` |
| Electron fuses: no `RunAsNode`, no `NODE_OPTIONS`, no `--inspect`, asar integrity, load app only from asar | `electron-builder.yml` |
| DevTools disabled in packaged builds | `src/main.js` |

## Develop

Requirements: Node 20+, Go 1.25+.

```bash
cd desktop
npm ci
npm run dev        # builds the Go sidecar and the React UI, then launches Electron
npm test           # unit tests + an integration test against the real sidecar
```

## Package

```bash
npm run dist         # installers for the current OS in desktop/release/
npm run dist:mac     # DMG + zip, separate Apple silicon (arm64) and Intel (x64) builds
npm run dist:win     # NSIS installer (x64), per-user, lets you pick the folder
npm run dist:linux   # AppImage + deb (x64)
npm run dist:dir     # unpacked app only, faster for local checks
```

Build each OS's installers on that OS. The Go sidecar is pure Go (`CGO_ENABLED=0`) and
cross-compiles anywhere, but macOS signing and DMGs need a Mac and the NSIS installer
is most reliable on Windows.

`scripts/build-backend.mjs` writes the sidecar to `build/bin/<os>-<arch>/` using
electron-builder's names (`mac`, `win`, `linux` and `x64`, `arm64`), and
`electron-builder.yml` picks the matching folder, so an Intel package can never ship
the Apple silicon binary. Build other targets with
`node scripts/build-backend.mjs --os mac --arch arm64,x64`.

Where the sidecar ends up:

| OS | Location in the installed app |
| --- | --- |
| macOS | `SecureVault.app/Contents/MacOS/securevault-server` (Apple expects helper executables there, so they are signed and notarized as code) |
| Windows | `resources\bin\securevault-server.exe` |
| Linux | `resources/bin/securevault-server` |

On macOS the app uses minimal entitlements (`assets/entitlements.mac.plist`, JIT only)
under the hardened runtime. App icons live in `assets/`.

Builds are **not code signed yet**, and there is no auto-update. See
[`docs/research/desktop-installers.md`](../docs/research/desktop-installers.md) for the
signing and update plan.

## Installing an unsigned build

- **macOS 15 and later:** opening the app shows a warning that it cannot be verified.
  Close it, open **System Settings > Privacy & Security**, scroll down, choose
  **Open Anyway**, and confirm. Control-click > Open no longer skips the check.
- **macOS Keychain prompt:** each new unsigned build looks like a different app to the
  Keychain, so after an update macOS asks for your login password to let SecureVault
  read "SecureVault Safe Storage". Choose **Always Allow**. If you choose Deny, the vault
  will not open until you allow it (Keychain Access > the item > Access Control).
- **Windows:** SmartScreen shows "Windows protected your PC". Choose **More info > Run
  anyway**.
- **Linux:** prefer the `.deb` on Ubuntu 24.04 and later. It installs an AppArmor profile
  so the Chromium sandbox keeps working. The AppImage starts with `--no-sandbox` on
  systems that restrict unprivileged user namespaces, which turns off the renderer
  sandbox listed under Desktop hardening.

## Data and backup

The vault lives in the OS user-data directory for "SecureVault"
(`~/Library/Application Support/SecureVault` on macOS, `%APPDATA%\SecureVault` on
Windows, `~/.config/SecureVault` on Linux):

- `vault.db` (plus `-wal`/`-shm` while running): encrypted credential payloads and metadata
- `vault-key.bin`: the encryption key, wrapped by the OS keychain
- `Local State` (Windows): holds the DPAPI-protected key that unwraps `vault-key.bin`.
  If it is lost or replaced, Electron silently makes a new one and the old
  `vault-key.bin` can no longer be opened.

Back up all of them together, with the app closed. `vault-key.bin` can only be
unwrapped by the same OS user account on the same machine (and, on macOS, the same
Keychain), so a backup restored elsewhere will not open. Losing it makes the vault
unreadable; the app refuses to create a new key while `vault.db` exists. If unlocking
fails, the error dialog explains the likely cause for your OS.

Do not change `appId` or `productName` in `electron-builder.yml`: they decide the
data directory and the Keychain item, so renaming would orphan existing vaults.

## Linux keyring

On Linux, `safeStorage` needs GNOME Keyring or KWallet. Without one Chromium falls back
to a fixed obfuscation key, and SecureVault refuses to start. Set
`SECUREVAULT_ALLOW_WEAK_KEYSTORE=1` only if you accept a key that is not really
protected at rest.
