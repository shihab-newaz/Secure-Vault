# SecureVault

> **Pre-release notice:** SecureVault is a security-focused portfolio project, not an independently audited password manager. Review the threat model and limitations before use.

SecureVault is a personal credential-vault desktop app for Windows, macOS, and Linux, built with Electron, React, TypeScript, Go, Gin, SQLite, Argon2id, and AES-256-GCM. It demonstrates application-level encryption, server-side sessions, resource ownership checks, masked credential views, and security audit events.

The server has decryption capability. SecureVault is **not** a zero-knowledge architecture.

The prioritized work and release gates are tracked in [docs/roadmap.md](docs/roadmap.md).

## Current status

- Security review: P0 remediation implemented; verification in progress
- Production use: not supported
- Real secrets: do not store
- Release tag: none

## Local structure

- `desktop/`: Electron shell, packaging, and installers
- `backend/`: Go API, run by the desktop app as a loopback-only sidecar on a local SQLite file
- `frontend/`: React/Vite UI, served by the sidecar
- `docs/`: architecture, security, ADRs, and research notes

## Security model

- AES-256-GCM application encryption with a unique nonce per write
- Argon2id account-password hashing
- server-side, hashed session tokens in HttpOnly cookies
- owner-scoped credential queries
- masked list/detail responses
- password re-authentication for Copy and View
- security-event audit records without credential values

See [architecture](docs/architecture.md), [security design](docs/security.md), [threat model](docs/threat-model.md), and [privacy](docs/privacy.md).

## Run from source

Requirements: Node 20+ and Go 1.25+.

```bash
cd desktop && npm ci && npm run dev
```

The app runs the Go API as a loopback-only sidecar with a local SQLite file, and the encryption key is protected by the OS keychain. See [desktop/README.md](desktop/README.md) for the design, hardening, and backup notes, and [ADR 0002](docs/adr/0002-desktop-electron-sidecar.md) for the decision record.

## Build installers

Build each OS's installers on that OS. Output goes to `desktop/release/`.

```bash
cd desktop && npm ci
npm run dist:mac     # DMG + zip, Apple silicon and Intel
npm run dist:win     # NSIS installer (x64)
npm run dist:linux   # AppImage + deb (x64)
```

Installers are **not code signed yet** and do not auto-update, so macOS and Windows warn on first launch. [desktop/README.md](desktop/README.md#installing-an-unsigned-build) explains how to open them and what to back up. The signing and update plan is in [docs/research/desktop-installers.md](docs/research/desktop-installers.md).

## Verification

```bash
cd backend && go test ./... && go vet ./...
cd frontend && npm ci && npm run test:run && npm run build
cd desktop && npm ci && npm run build:all && npm test
```

## Limitations

- The server and its administrator can decrypt vault entries.
- There is no encryption-key rotation or hardware-backed key integration yet.
- Rate limits are process-local and intended for a single application instance.
- Browser extensions and compromised client devices can read displayed or copied values.
- Audit records are application records, not cryptographically immutable logs.
