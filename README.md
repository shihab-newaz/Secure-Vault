# SecureVault

> **Pre-release security notice:** SecureVault is under active remediation following an internal security review. The current baseline is not production-ready and must not be used to store real credentials.

SecureVault is a personal credential-vault portfolio project built with React, TypeScript, Go, Gin, pgx, PostgreSQL, Argon2id, and AES-256-GCM. It demonstrates application-level encryption, server-side sessions, resource ownership checks, masked credential views, and security audit events.

The server has decryption capability. SecureVault is **not** a zero-knowledge architecture.

The prioritized remediation work and release gates are tracked in [docs/roadmap.md](docs/roadmap.md). A public release will not be tagged until the critical security gates and clean-build checks pass.

## Current status

- Security review: remediation in progress
- Production use: not supported
- Real secrets: do not store
- Release tag: none

## Local structure

- `backend/`: Go HTTP API and persistence
- `frontend/`: React/Vite client
- `backend/migrations/`: PostgreSQL schema
- `.github/workflows/`: build, test, and security scanning

