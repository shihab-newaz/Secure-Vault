# SSH agent: findings for later

Research date: 2026-12-08. SSH agent support is deferred. These are the facts gathered before deferring it, tested under Electron 45.6.1 (Node 24.23.0, BoringSSL) on Windows.

## Libraries

- **`ssh2` (npm, 1.17.0)** can act as the agent: `new AgentProtocol(false)` emits `identities` and `sign` events, answered with `getIdentitiesReply` and `signReply`. It parsed passphrase-protected `openssh-key-v1` keys (bcrypt KDF, aes256-ctr) for Ed25519, ECDSA P-256 and RSA-3072, and signed with all of them. Its runtime dependencies (`asn1`, `bcrypt-pbkdf`, `tweetnacl`) are pure JavaScript; the native parts are optional.
  - **Blocking bug:** the agent role does not skip the body of unknown messages. Windows OpenSSH 9.5 sends `session-bind` (type 27) first, and the leftover bytes produce extra failure replies, so `ssh` reports "agent refused operation". The fix is open as [ssh2 PR #1493](https://github.com/mscdex/ssh2/pull/1493). A small framing filter that handles type 27 itself worked around it.
  - ECDSA signatures must be converted from DER to SSH's (r, s) format before `signReply`.
- **`node:crypto` under BoringSSL** signs Ed25519, RSA PKCS#1 v1.5 (SHA-1, SHA-256, SHA-512) and ECDSA (P-256, P-384, P-521).
- **Go `x/crypto/ssh/agent`** passes type-27 messages to `ExtendedAgent.Extension`, but has no `session-bind` parser. A Windows named-pipe listener needs `github.com/Microsoft/go-winio`.

## What the agent can see

- Git commit signing data starts with `SSHSIG` and the namespace (`git`). Login signing data is a user-auth request (`type=50`, the user name, `ssh-connection`). So the two can be told apart.
- The destination is only known through `session-bind@openssh.com` (OpenSSH 8.9 and later), and it gives the server's host key, not a hostname. Mapping it to a name means looking it up in `known_hosts`. Without it, the agent sees only a session id and the user name.

## Windows

- `ssh.exe` uses the pipe `\\.\pipe\openssh-ssh-agent` unless `SSH_AUTH_SOCK` overrides it. The built-in "OpenSSH Authentication Agent" service owns that pipe when it runs; it ships disabled.
- Node's `net.createServer().listen('\\\\.\\pipe\\…')` works under Electron.
- 1Password asks users to disable the built-in service and listens on the default pipe itself. KeePassXC is not an agent; it loads keys into Pageant or the Windows service.

## Sources

- [OpenSSH PROTOCOL.agent](https://raw.githubusercontent.com/openssh/openssh-portable/master/PROTOCOL.agent)
- [ssh2 PR #1493](https://github.com/mscdex/ssh2/pull/1493)
- [1Password: get started with SSH](https://developer.1password.com/docs/ssh/get-started/)
- [KeePassXC SSH agent docs](https://github.com/keepassxreboot/keepassxc/blob/develop/docs/topics/SSHAgent.adoc)
- [Microsoft Learn: OpenSSH key management](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement)
