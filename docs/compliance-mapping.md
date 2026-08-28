# Control Alignment

SecureVault is designed using controls aligned with GDPR privacy principles, SOC 2 Trust Services Criteria, and OWASP guidance. This does not claim certification or attestation.

| Area | Evidence | Limitation |
| --- | --- | --- |
| Confidentiality | AES-256-GCM payloads; runtime key | Server can decrypt; no rotation |
| Access control | Server sessions and owner-scoped SQL | No organizational roles |
| Authentication | Argon2id and rate limits | Process-local limits; no MFA |
| Accountability | CI and structured audit events | Audit is not cryptographically immutable |
| Minimization | Metadata-only list/export behavior | Operator-defined retention |
| Erasure | Cascading account deletion | Backup erasure is operational |
| Secure development | Tests, vet, dependency and secret scans | No independent penetration test |
