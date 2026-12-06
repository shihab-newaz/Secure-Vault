# ADR 0002: Electron desktop app with a local Go sidecar

## Status

Accepted.

## Context

SecureVault ships as a browser UI, a Go API, and PostgreSQL in Docker. A desktop build
should run without Docker or a database server, and should keep the existing security
model and code rather than fork it.

## Decision

- Package the React UI in Electron, and run the existing Go API as a child process
  bound to `127.0.0.1` on a random port. The UI is served by the Go process so the API
  and UI share one origin, keeping HttpOnly cookies, CSRF headers, and CSP unchanged.
- Add a `sqlite` storage mode (pure-Go `modernc.org/sqlite`) for desktop. PostgreSQL and
  memory modes are unchanged.
- Generate the 32-byte key per installation, keep it wrapped by the OS keychain through
  Electron `safeStorage`, and pass it to the sidecar over stdin.
- Run the renderer sandboxed with context isolation, a one-function preload bridge, and
  a request filter that blocks everything except the local origin.

## Consequences

- The application logic, cryptography, and tests stay in one Go codebase.
- The machine's OS account now protects the key: anyone who can run code as that user
  can unwrap it. This is the same trust level as other desktop password managers that
  do not use a separate master-key derivation.
- Other local processes can reach the loopback port, but still need a valid session
  cookie or the master password. The Host check blocks browser DNS-rebinding.
- The key is tied to one machine; moving a vault needs a future export/import flow.
- The server can still decrypt; this remains a non-zero-knowledge design (ADR 0001).
