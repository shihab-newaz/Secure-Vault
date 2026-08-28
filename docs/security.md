# Security Design

## Cryptography

Credential JSON is encrypted with Go's standard-library AES-256-GCM implementation. Each encryption obtains a 12-byte nonce from `crypto/rand`; the authentication tag is stored with ciphertext. Invalid nonces and modified ciphertext fail before plaintext is returned. The current scheme does not use associated data or key versioning.

Account passwords use Argon2id with 64 MiB memory, three iterations, four lanes, a 16-byte salt, and a 32-byte output. Stored PHC parameters are bounded before verification.

Recovery codes have 12 independently sampled characters from a 32-character alphabet and are stored as SHA-256 digests. Their protection comes from random entropy and one-time use, not password hashing.

## Sessions and disclosure

Sessions expire after 24 hours. Only token digests are persisted. Login creates a fresh token; logout deletes it; password change and recovery revoke existing sessions. Production forces Secure cookies.

Credential lists do not decrypt. Normal detail responses mask secret fields. Copy and View require the account password, ownership checks, and a limiter keyed by client IP plus hashed session identity.

## Web and operational controls

SQL is parameterized. Gin limits bodies to 1 MiB, emits generic internal errors, constrains credential fields, restricts CORS, and applies security headers. State-changing cookie requests require a non-simple request header and same-origin/CORS enforcement. Nginx adds CSP and clickjacking headers.

Production must use HTTPS, `ENVIRONMENT=production`, and `STORAGE_MODE=postgres`. Inject the key through a deployment secret, keep it separate from database backups, restrict database roles, and trust proxy headers only from the configured reverse proxy.
