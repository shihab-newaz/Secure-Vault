# Security Policy

## Core Security Stance & Threat Assumption

SecureVault is an open-source personal credential vault built to showcase security-conscious engineering practices, defensive API design, and cryptographic controls.

> [!IMPORTANT]
> **Server-Side Application Encryption Disclosure**:
> SecureVault uses server-side envelope/application encryption with AES-256-GCM. 
> **SecureVault is NOT a zero-knowledge vault.** The backend server holds the `CREDENTIAL_ENCRYPTION_KEY` in memory and performs decryption operations on behalf of authenticated, authorized users.

> [!NOTE]
> **Compliance Alignment Statement**:
> This project is designed with controls aligned to GDPR privacy principles, OWASP ASVS 5.0.0, and SOC 2 Trust Services Criteria. It is **not** certified or audited by accredited compliance bodies.

---

## Supported Versions

Only the current main release branch receives security patches.

| Version | Supported          |
| ------- | ------------------ |
| 1.0.x   | :white_check_mark: |
| < 1.0   | :x:                |

---

## Reporting a Vulnerability

If you discover a security vulnerability within SecureVault, please adhere to responsible disclosure guidelines:

1. **Do not create a public GitHub issue.**
2. Send an email describing the vulnerability, proof of concept, and affected version to: `security@securevault.local` (or file a private GitHub Security Advisory).
3. Include the following details:
   - Type of vulnerability (e.g., cryptographic flaw, rate-limit bypass, session fixation, disclosure in logs).
   - Step-by-step reproduction instructions.
   - Potential impact.
   - Proposed remediation (if available).

### Response Timelines
- **Initial acknowledgment**: Within 48 hours.
- **Triage and assessment**: Within 5 business days.
- **Fix release and coordinated disclosure**: Within 30 days.

---

## Security Invariants

The codebase enforces the following non-negotiable security invariants:

1. **Zero Plaintext Secrets in Persistence**: No password, API key, token, or connection secret is ever stored unencrypted in PostgreSQL.
2. **Distinct Nonces**: Every AES-256-GCM encryption generates a fresh 12-byte cryptographically secure random nonce (`crypto/rand`). Nonces are never reused.
3. **No Secrets in Logs or Audit Trails**: Request logging and the immutable `audit_events` table explicitly strip and redact request bodies, credentials, tokens, and encryption keys.
4. **Argon2id for Password Hashes**: Login passwords and recovery codes are hashed using Argon2id with memory-hard parameters (OWASP ASVS baseline). Passwords are never encrypted; they are only hashed.
5. **Masked Secret Disclosure**: Secret values are never returned in list endpoints. The `Copy` flow extracts and copies values directly into the client clipboard without mounting into the visible DOM. The `Reveal` flow requires password re-authentication and triggers a 15-second auto-remasking timer.
6. **Session Protections**: Authenticated sessions are issued via `HttpOnly`, `Secure`, `SameSite=Lax` cookies. Authentication tokens are never placed into `localStorage` or `sessionStorage`.
