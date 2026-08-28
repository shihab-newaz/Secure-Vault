# Architecture

SecureVault is intentionally a small, single-service application. React is served by Nginx, which proxies same-origin API calls to a Go/Gin process. PostgreSQL stores users, hashed sessions, encrypted credential payloads, recovery-code digests, and audit events.

```mermaid
flowchart LR
    B[Browser / React] -->|HTTPS + HttpOnly cookie| N[Nginx]
    N -->|/api| G[Go / Gin]
    G --> A[Authentication and authorization]
    G --> C[AES-256-GCM credential service]
    G --> D[(PostgreSQL)]
    K[Deployment secret] -->|32-byte key at startup| C
```

## Trust boundaries

- The browser receives plaintext only for an explicitly re-authenticated Copy or View request.
- Gin derives user identity from a server-side session; credential IDs supplied by clients never determine ownership.
- The credential service is the normal decryption boundary.
- PostgreSQL receives ciphertext, nonce, metadata, password hashes, recovery-code digests, and hashed session tokens.
- The deployment environment supplies the encryption key separately from repository content.

Creation validates and encrypts a credential payload. Listing selects metadata only. Editing decrypts the owned record, merges explicitly supplied fields, validates, and re-encrypts with a new nonce. Copy/View verify the account password before decrypting one field.

There are no microservices, brokers, caches, or distributed rate limits. The process-local limiter and single application instance are explicit constraints.
