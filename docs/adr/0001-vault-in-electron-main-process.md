# The vault runs in Electron's main process, with no server

SecureVault started as a web app (React, a Go API and PostgreSQL), and its first desktop build wrapped that unchanged: Electron launched the Go API as a sidecar on a loopback port and the UI talked to it over HTTP. Once the app became desktop-only, that design kept a web app's attack surface (an open port any local process could reach, so it needed sessions, cookies, CSRF, CORS and a Host guard) and two runtimes to build and sign. We rewrote the vault in TypeScript inside Electron's main process. The UI reaches it through a preload bridge over IPC, and nothing listens on the network.

## Considered options

- **Keep Go, talk over stdin instead of a port.** It removes the port, but keeps two languages and a second binary to build per platform and sign.
- **Run the vault in a separate `utilityProcess`.** It isolates the vault from the main process, but brings back process management. A personal vault's queries take microseconds, so they do not block the main process.

## Consequences

- The vault uses only Electron's built-in `node:crypto` and `node:sqlite`. Electron uses BoringSSL, whose Node build lacks Argon2 (`ERR_CRYPTO_ARGON2_NOT_SUPPORTED`), so key derivation uses scrypt (ADR 0002).
- `node:sqlite` is a release candidate in Node 24. Upgrading Electron needs the vault tests to pass first.
- `src/main/vault` has no Electron imports, so it is tested directly against real SQLite files.
