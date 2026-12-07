# SecureVault

A desktop password manager that keeps one person's credentials in one encrypted vault on their own computer.

## Vault and access

**Vault**:
The encrypted store of one person's credentials on one computer. There is exactly one Vault per installation, and it has no email, username or other identity.
_Avoid_: Account, user, profile

**Master Password**:
The secret the owner types to unlock the Vault. It is the only way into the Vault besides a Recovery Code.
_Avoid_: Login password, account password

**Unlock**:
Opening the Vault with the Master Password so its credentials can be read and changed.
_Avoid_: Log in, sign in, authenticate

**Lock**:
Closing the Vault so nothing in it can be read until the next Unlock. It happens on request, after a period of inactivity, or when the app quits.
_Avoid_: Log out, sign out, end session

**Unlocked**:
The state between an Unlock and the next Lock.
_Avoid_: Session, logged in

**Recovery Code**:
A one-time code, issued when the Vault is created, that can Unlock the Vault in place of a forgotten Master Password.
_Avoid_: Backup code, reset code

## Contents

**Credential**:
One saved entry in the Vault, such as a website login or an API key, made of a Credential Type, a name and its fields.
_Avoid_: Item, entry, secret, record

**Credential Type**:
The kind of Credential, which decides its fields: Website, Application, API, Database or Generic.
_Avoid_: Category, template

**Secret Field**:
A field of a Credential whose value stays hidden until the owner chooses to Reveal or Copy it, such as a password or API key.
_Avoid_: Sensitive field, protected field

**Reveal**:
Showing a Secret Field's value on screen.

**Copy**:
Putting a Secret Field's value on the clipboard, which is cleared again shortly after.

## Moving data

**Backup**:
A copy of the encrypted Vault saved as a file, which opens on any computer with the Master Password.
_Avoid_: Export, snapshot, sync

**Restore**:
Replacing this installation's Vault with one from a Backup.
_Avoid_: Import, sync

**Import**:
Adding Credentials to the Vault from another password manager's or browser's export file.
_Avoid_: Restore, migrate

## History

**Activity Log**:
The Vault's local, append-only history of what happened to it, such as Unlocks, failed Unlocks, Reveals, Copies and changes to Credentials.
_Avoid_: Audit log, audit trail, event log
