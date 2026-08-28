# SecureVault Remediation Roadmap

## P0 — Security and runnable baseline

- Remove repository-provided encryption-key defaults and fail closed on invalid production configuration.
- Require password re-authentication for every Copy and View disclosure.
- Preserve stored secrets when editing non-secret credential fields.
- Prevent automatic production fallback to volatile memory storage.
- Make frontend builds, tests, Docker Compose, and CI pass from a clean checkout.
- Add HTTP-level security regression coverage.
- Replace overstated security/compliance claims with implementation-backed documentation.

## Release gates

- All eight critical security gates pass.
- Backend tests and vet pass; Linux CI race tests pass.
- Frontend tests and production build pass.
- Secret and dependency scans have no unresolved high or critical findings.
- Docker Compose starts with an operator-supplied key and both services report healthy.

## Later improvements

- Transactional setup, recovery, password rotation, and account deletion.
- Database-enforced single-owner initialization.
- Key versioning and rotation design.
- Expanded PostgreSQL integration and browser end-to-end tests.
