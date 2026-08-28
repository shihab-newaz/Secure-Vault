# ADR 0001: Server-side application encryption

## Status

Accepted.

## Decision

Encrypt complete credential payloads in Go with AES-256-GCM using one deployment-supplied 32-byte key. Persist ciphertext and a unique random nonce. Decrypt only after ownership checks and, for plaintext disclosure, password re-authentication.

## Consequences

Database-only compromise does not directly disclose credential values. The server can decrypt, so this is not zero knowledge. Server, administrator, hosting-account, or combined key-and-database compromise remains catastrophic. Key-versioned rotation requires a future schema and operational migration.
