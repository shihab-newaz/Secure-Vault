# Privacy

SecureVault processes an account email, credential metadata and encrypted payloads, session IP/user-agent metadata, and security audit events. It has no advertising, analytics, or third-party telemetry.

- **Minimization:** list responses return metadata; audit metadata excludes credential values.
- **Purpose limitation:** IP and user agent support session and security-event review.
- **Portability:** export includes profile, credential metadata, and audit records. It intentionally excludes plaintext secrets and is not a complete vault backup.
- **Erasure:** password-confirmed account deletion cascades through sessions, credentials, and recovery codes. Foreign-key behavior may retain de-identified audit events.
- **Storage limitation:** sessions expire after 24 hours. Operators must define audit and backup retention; the application does not automate those schedules.

This portfolio implementation is not legal advice or evidence of certification.
