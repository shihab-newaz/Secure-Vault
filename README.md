# SecureVault

> **Pre-release notice:** SecureVault is a security-focused portfolio project, not an independently audited password manager. Review the threat model and limitations before use.

SecureVault is a personal credential-vault portfolio project built with React, TypeScript, Go, Gin, pgx, PostgreSQL, Argon2id, and AES-256-GCM. It demonstrates application-level encryption, server-side sessions, resource ownership checks, masked credential views, and security audit events.

The server has decryption capability. SecureVault is **not** a zero-knowledge architecture.

The prioritized work and release gates are tracked in [docs/roadmap.md](docs/roadmap.md).

## Current status

- Security review: P0 remediation implemented; verification in progress
- Production use: not supported
- Real secrets: do not store
- Release tag: none

## Local structure

- `backend/`: Go HTTP API and persistence
- `frontend/`: React/Vite client
- `backend/migrations/`: PostgreSQL schema
- `desktop/`: Electron desktop app (Go sidecar + local SQLite)
- `.github/workflows/`: build, test, and security scanning

## Security model

- AES-256-GCM application encryption with a unique nonce per write
- Argon2id account-password hashing
- server-side, hashed session tokens in HttpOnly cookies
- owner-scoped credential queries
- masked list/detail responses
- password re-authentication for Copy and View
- security-event audit records without credential values

See [architecture](docs/architecture.md), [security design](docs/security.md), [threat model](docs/threat-model.md), and [privacy](docs/privacy.md).

## Quick start

Requirements: Docker with Compose v2 and OpenSSL.

```bash
cp .env.example .env
openssl rand -base64 32
```

Paste the generated value into `CREDENTIAL_ENCRYPTION_KEY` in the ignored `.env`, then run `docker compose up --build` and open `http://localhost:5173`. Never reuse the development database password or run the HTTP development configuration on a public network.

## Desktop app

SecureVault also runs as a single-user Electron desktop app with no Docker or PostgreSQL. The Go API runs as a loopback-only sidecar with a local SQLite file, and the encryption key is protected by the OS keychain.

```bash
cd desktop && npm ci && npm run dev
```

See [desktop/README.md](desktop/README.md) for the design, hardening, packaging, and backup notes, and [ADR 0002](docs/adr/0002-desktop-electron-sidecar.md) for the decision record.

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
