# Security Policy

## Security boundary

SecureVault uses server-side application encryption with AES-256-GCM. The server holds `CREDENTIAL_ENCRYPTION_KEY` in process memory and decrypts authorized values on demand.

> The server has decryption capability. SecureVault is not a zero-knowledge architecture.

A server, hosting-account, administrator, or simultaneous database-and-key compromise can expose plaintext credentials. See [the threat model](docs/threat-model.md) for mitigations and residual risks.

## Implemented controls

- Credential payloads are encrypted before PostgreSQL persistence with AES-256-GCM and a fresh random 12-byte nonce.
- Account passwords use Argon2id with per-password random salts.
- Recovery codes are high-entropy random one-time values stored as SHA-256 digests. This is intentionally not described as password hashing.
- Session tokens are random, stored server-side only as SHA-256 digests, and delivered in HttpOnly, SameSite cookies; production forces the Secure flag.
- Credential routes require an authenticated session and constrain resource access by authenticated `user_id`.
- List and normal detail responses contain metadata or masked values, never plaintext secrets or ciphertext.
- Both Copy and View require server-side password re-authentication and are rate-limited.
- Request logging excludes bodies and query strings. Audit callers use structured metadata without credential values.

## Key management

No operational encryption key is provided by the repository. Supply a base64-encoded 32-byte key through deployment secret configuration. Persistent storage fails closed if the key is missing or invalid. Back up the key separately from the database; losing it makes stored credentials unrecoverable.

The current design has one application key and no online key rotation. Key versioning and rotation remain documented limitations.

## Compliance statement

SecureVault is designed using controls aligned with GDPR privacy principles, SOC 2 Trust Services Criteria, and OWASP guidance. It is not SOC 2 certified or attested, GDPR certified, or approved by a regulator.

## Reporting a vulnerability

Do not open a public issue for an undisclosed vulnerability. Use a private GitHub Security Advisory for this repository and include reproduction steps, impact, and affected version. No guaranteed commercial response SLA is offered for this portfolio project.
