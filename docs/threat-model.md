# Threat Model

## Scope and assumptions

Assets are credential plaintext, the application encryption key, the account password, recovery codes, sessions, personal metadata, and audit evidence. The browser, reverse proxy, Go process, PostgreSQL, deployment secret store, backups, and CI/repository are separate trust surfaces. HTTPS and a correctly configured host are operational prerequisites.

| Threat | Asset and attack path | Impact | Mitigation | Residual risk |
| --- | --- | --- | --- | --- |
| Database dump compromise | Attacker obtains tables or backups | Offline access to account metadata, hashes, ciphertext, and audit data | AES-GCM payload encryption; Argon2id passwords; hashed sessions and recovery codes | Email and credential names remain visible; weak account passwords can be attacked; ciphertext is exposed indefinitely |
| Encryption-key compromise | Runtime secret, environment, or secret-store access | Database ciphertext can be decrypted | Key excluded from current repository configuration; strict 32-byte validation; separate secret injection | Key plus database compromise exposes the vault; no rotation/versioning exists |
| Server compromise | Code execution or process-memory access | Live plaintext and key theft; API control | Least-privilege container user, limited dependencies, generic errors, security updates | A fully compromised server defeats server-side encryption |
| Credential leakage through logs | Body/error/debug logging captures submitted or decrypted data | Secret disclosure through log access | Request logger omits bodies/query strings; structured audit metadata excludes values | Panic values and future call sites require review; operators control surrounding proxy/platform logs |
| SQL injection | Crafted names, IDs, or payload fields alter queries | Data theft or corruption | Parameterized pgx queries; UUID parsing; field validation | New queries or unsafe operational tooling can reintroduce risk |
| XSS | Stored names/metadata or dependency compromise executes script | Actions under the victim session; displayed secret theft | React escaping, CSP, HttpOnly cookies, dependency scanning | Malicious extensions and compromised dependencies can observe DOM/clipboard values |
| CSRF | Cross-site page submits authenticated mutations | Credential/account changes | SameSite cookie, constrained credentialed CORS, required custom request header | Incorrect origin/proxy configuration can weaken the defense; no synchronizer token is used |
| Brute-force login | Repeated password guesses by IP/distributed sources | Account takeover | Argon2id and IP limiter; generic failures | Limiter is process-local and distributed attackers can rotate IPs |
| Brute-force disclosure | Stolen session repeatedly guesses password on Copy/View | Plaintext extraction | Password re-authentication and IP-plus-session limiter; failed-event audit | Process restart resets counters; distributed infrastructure needs shared limits |
| Session theft | Cookie or raw bearer token is stolen | Authenticated vault access until expiry/revocation | Random 256-bit token, hashed storage, HttpOnly/SameSite/Secure production cookie, logout and password-change revocation | A stolen live cookie permits metadata access and password guessing until revoked/expired |
| Malicious browser extension | Extension reads page content or clipboard | Revealed/copied secret theft | Default masking and 15-second View remask | Extensions with broad permissions remain outside the web application's control |
| Compromised hosting account | Attacker controls deployment, environment, and backups | Complete vault compromise | Provider MFA/least privilege and separate secrets/backups are operator requirements | Application controls cannot withstand full hosting-account control |
| Secrets committed to Git | Developer commits `.env`, keys, or real fixtures | Persistent public disclosure | Ignore rules and CI Gitleaks full-history scan; examples contain placeholders | Ignore rules do not prevent forced adds; history rewriting and key rotation are required after an incident |
| Backup exposure | Database snapshot is copied | Metadata/hash/ciphertext exposure | Application encryption and separate key storage | Backup plus key exposes plaintext; retention/deletion are operator responsibilities |
| Administrator/insider access | Privileged operator reads environment and database or modifies service | Plaintext extraction and evidence tampering | Explicit non-zero-knowledge disclosure, least-privilege deployment/database roles, audit events | A sufficiently privileged insider can decrypt and alter records; audit log is not tamper-proof |

## Security objectives

1. Database-only compromise must not reveal credential plaintext.
2. Every plaintext Copy/View requires an authenticated owner and fresh password verification.
3. Normal lists/details must not contain plaintext or ciphertext.
4. Modified ciphertext must fail authentication.
5. Production must fail closed without persistent storage and operator-supplied key material.
6. Documentation must state where application controls end and operational responsibility begins.
