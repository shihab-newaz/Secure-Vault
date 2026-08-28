-- Users
-- name: CreateUser :one
INSERT INTO users (id, email, password_hash, created_at, updated_at)
VALUES ($1, $2, $3, NOW(), NOW())
RETURNING id, email, created_at, updated_at;

-- name: GetUserByEmail :one
SELECT id, email, password_hash, created_at, updated_at
FROM users
WHERE email = $1;

-- name: GetUserByID :one
SELECT id, email, password_hash, created_at, updated_at
FROM users
WHERE id = $1;

-- name: UpdateUserPassword :exec
UPDATE users
SET password_hash = $2, updated_at = NOW()
WHERE id = $1;

-- name: CountUsers :one
SELECT COUNT(*) FROM users;

-- name: DeleteUser :exec
DELETE FROM users WHERE id = $1;

-- Sessions
-- name: CreateSession :one
INSERT INTO sessions (id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at)
VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
RETURNING id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at;

-- name: GetSessionByID :one
SELECT id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at
FROM sessions
WHERE id = $1 AND expires_at > NOW();

-- name: UpdateSessionActivity :exec
UPDATE sessions
SET last_active_at = NOW()
WHERE id = $1;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE id = $1;

-- name: DeleteUserSessions :exec
DELETE FROM sessions WHERE user_id = $1;

-- name: CleanExpiredSessions :exec
DELETE FROM sessions WHERE expires_at <= NOW();

-- Credentials
-- name: CreateCredential :one
INSERT INTO credentials (id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at)
VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
RETURNING id, user_id, type, name, created_at, updated_at;

-- name: ListCredentialsMetadata :many
-- Note: Intentionally omits encrypted_payload and nonce to guarantee that list queries never load or leak ciphertext
SELECT id, user_id, type, name, created_at, updated_at
FROM credentials
WHERE user_id = $1
ORDER BY updated_at DESC;

-- name: GetCredentialForDecryption :one
SELECT id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at
FROM credentials
WHERE id = $1 AND user_id = $2;

-- name: UpdateCredential :one
UPDATE credentials
SET type = $3, name = $4, encrypted_payload = $5, nonce = $6, updated_at = NOW()
WHERE id = $1 AND user_id = $2
RETURNING id, user_id, type, name, created_at, updated_at;

-- name: DeleteCredential :exec
DELETE FROM credentials
WHERE id = $1 AND user_id = $2;

-- Recovery Codes
-- name: CreateRecoveryCode :one
INSERT INTO recovery_codes (id, user_id, code_hash, created_at)
VALUES ($1, $2, $3, NOW())
RETURNING id, user_id, created_at;

-- name: ListActiveRecoveryCodes :many
SELECT id, user_id, code_hash, created_at
FROM recovery_codes
WHERE user_id = $1 AND used_at IS NULL;

-- name: MarkRecoveryCodeUsed :exec
UPDATE recovery_codes
SET used_at = NOW()
WHERE id = $1;

-- Audit Events
-- name: CreateAuditEvent :one
INSERT INTO audit_events (id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
RETURNING id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at;

-- name: ListAuditEventsByUser :many
SELECT id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at
FROM audit_events
WHERE user_id = $1
ORDER BY created_at DESC
LIMIT $2 OFFSET $3;

-- Export All User Data (GDPR)
-- name: ExportUserData :one
SELECT id, email, created_at, updated_at
FROM users
WHERE id = $1;
