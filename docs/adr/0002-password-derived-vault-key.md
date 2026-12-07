# The master password wraps the vault key, and the OS keychain is not used

The earlier desktop build stored a random key wrapped by the OS keychain (Electron `safeStorage`), and the master password only guarded the login screen. Anyone who could run code as the user could decrypt the vault without the password, and the vault could not move to another computer, because the key was tied to that machine's keychain and Electron's `Local State` file. Now a random vault key is wrapped in key slots: one derived from the master password and one from each recovery code, using scrypt. The vault file alone, or a backup, opens on any computer with the master password or a code, and with nothing less.

## Considered options

- **Argon2id instead of scrypt.** OWASP prefers it, but Electron's Node cannot run it (BoringSSL). It would need a WebAssembly package, a third-party dependency in the security core that also blocks the main process while it runs, or a native module that must be built and signed per platform. Built-in scrypt at N=2^17 (128 MiB, about 0.4 s) follows OWASP's scrypt guidance and runs off the main thread.
- **Password key plus keychain.** It adds a second factor tied to the machine, but brings back the backup and portability problems for little gain against malware that already runs as the user.

## Consequences

- Forgetting the master password and losing every recovery code means the vault is gone. No one can reset it.
- Changing the master password re-wraps one key rather than re-encrypting every credential.
- Recovery codes have 80 random bits, so their slots use a lighter scrypt cost (N=2^15) and checking all 8 stays fast.
