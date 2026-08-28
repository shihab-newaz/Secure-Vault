package database

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PostgresStore implements Store against a real PostgreSQL instance using pgxpool.
type PostgresStore struct {
	pool *pgxpool.Pool
}

// NewPostgresStore connects to PostgreSQL using pgxpool.
func NewPostgresStore(ctx context.Context, connString string) (*PostgresStore, error) {
	config, err := pgxpool.ParseConfig(connString)
	if err != nil {
		return nil, fmt.Errorf("failed to parse postgres config: %w", err)
	}

	config.MaxConns = 25
	config.MinConns = 5
	config.MaxConnLifetime = 1 * time.Hour
	config.MaxConnIdleTime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, fmt.Errorf("failed to create connection pool: %w", err)
	}

	// Ping database
	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("failed to ping postgres: %w", err)
	}

	return &PostgresStore{pool: pool}, nil
}

func (s *PostgresStore) Ping(ctx context.Context) error {
	return s.pool.Ping(ctx)
}

func (s *PostgresStore) Close() {
	if s.pool != nil {
		s.pool.Close()
	}
}

// AutoMigrate applies baseline schema tables if not present.
func (s *PostgresStore) AutoMigrate(ctx context.Context) error {
	migrationSQL := `
	CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

	CREATE TABLE IF NOT EXISTS users (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		email VARCHAR(255) NOT NULL UNIQUE,
		password_hash TEXT NOT NULL,
		singleton BOOLEAN NOT NULL DEFAULT TRUE,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
	ALTER TABLE users ADD COLUMN IF NOT EXISTS singleton BOOLEAN NOT NULL DEFAULT TRUE;
	CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_owner ON users(singleton);

	CREATE TABLE IF NOT EXISTS sessions (
		id VARCHAR(64) PRIMARY KEY,
		user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		ip_address VARCHAR(45),
		user_agent TEXT,
		expires_at TIMESTAMPTZ NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
	CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

	CREATE TABLE IF NOT EXISTS credentials (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		type VARCHAR(50) NOT NULL,
		name VARCHAR(255) NOT NULL,
		encrypted_payload TEXT NOT NULL,
		nonce TEXT NOT NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE INDEX IF NOT EXISTS idx_credentials_user_id ON credentials(user_id);
	CREATE INDEX IF NOT EXISTS idx_credentials_type ON credentials(type);
	CREATE INDEX IF NOT EXISTS idx_credentials_name ON credentials(name);

	CREATE TABLE IF NOT EXISTS recovery_codes (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		code_hash TEXT NOT NULL,
		used_at TIMESTAMPTZ,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON recovery_codes(user_id);

	CREATE TABLE IF NOT EXISTS audit_events (
		id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		user_id UUID REFERENCES users(id) ON DELETE SET NULL,
		credential_id UUID REFERENCES credentials(id) ON DELETE SET NULL,
		event_type VARCHAR(50) NOT NULL,
		ip_address VARCHAR(45),
		user_agent TEXT,
		metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
		created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	CREATE INDEX IF NOT EXISTS idx_audit_events_user_id ON audit_events(user_id);
	CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);
	`
	_, err := s.pool.Exec(ctx, migrationSQL)
	return err
}

func (s *PostgresStore) CreateUser(ctx context.Context, email, passwordHash string) (*User, error) {
	u := &User{}
	query := `
		INSERT INTO users (email, password_hash, created_at, updated_at)
		VALUES ($1, $2, NOW(), NOW())
		RETURNING id, email, password_hash, created_at, updated_at;
	`
	err := s.pool.QueryRow(ctx, query, email, passwordHash).Scan(
		&u.ID, &u.Email, &u.PasswordHash, &u.CreatedAt, &u.UpdatedAt,
	)
	if err != nil {
		return nil, fmt.Errorf("failed to create user: %w", err)
	}
	return u, nil
}

func (s *PostgresStore) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	u := &User{}
	query := `
		SELECT id, email, password_hash, created_at, updated_at
		FROM users
		WHERE email = $1;
	`
	err := s.pool.QueryRow(ctx, query, email).Scan(
		&u.ID, &u.Email, &u.PasswordHash, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *PostgresStore) GetUserByID(ctx context.Context, id uuid.UUID) (*User, error) {
	u := &User{}
	query := `
		SELECT id, email, password_hash, created_at, updated_at
		FROM users
		WHERE id = $1;
	`
	err := s.pool.QueryRow(ctx, query, id).Scan(
		&u.ID, &u.Email, &u.PasswordHash, &u.CreatedAt, &u.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return u, nil
}

func (s *PostgresStore) UpdateUserPassword(ctx context.Context, id uuid.UUID, newPasswordHash string) error {
	query := `
		UPDATE users
		SET password_hash = $2, updated_at = NOW()
		WHERE id = $1;
	`
	tag, err := s.pool.Exec(ctx, query, id, newPasswordHash)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PostgresStore) CountUsers(ctx context.Context) (int64, error) {
	var count int64
	query := `SELECT COUNT(*) FROM users;`
	err := s.pool.QueryRow(ctx, query).Scan(&count)
	return count, err
}

func (s *PostgresStore) DeleteUser(ctx context.Context, id uuid.UUID) error {
	query := `DELETE FROM users WHERE id = $1;`
	tag, err := s.pool.Exec(ctx, query, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PostgresStore) CreateSession(ctx context.Context, id string, userID uuid.UUID, ip, ua string, expiresAt time.Time) (*Session, error) {
	sess := &Session{}
	query := `
		INSERT INTO sessions (id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at)
		VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
		RETURNING id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at;
	`
	err := s.pool.QueryRow(ctx, query, id, userID, ip, ua, expiresAt).Scan(
		&sess.ID, &sess.UserID, &sess.IPAddress, &sess.UserAgent, &sess.ExpiresAt, &sess.CreatedAt, &sess.LastActiveAt,
	)
	if err != nil {
		return nil, err
	}
	return sess, nil
}

func (s *PostgresStore) GetSessionByID(ctx context.Context, id string) (*Session, error) {
	sess := &Session{}
	query := `
		SELECT id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at
		FROM sessions
		WHERE id = $1 AND expires_at > NOW();
	`
	err := s.pool.QueryRow(ctx, query, id).Scan(
		&sess.ID, &sess.UserID, &sess.IPAddress, &sess.UserAgent, &sess.ExpiresAt, &sess.CreatedAt, &sess.LastActiveAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return sess, nil
}

func (s *PostgresStore) UpdateSessionActivity(ctx context.Context, id string) error {
	query := `UPDATE sessions SET last_active_at = NOW() WHERE id = $1;`
	_, err := s.pool.Exec(ctx, query, id)
	return err
}

func (s *PostgresStore) DeleteSession(ctx context.Context, id string) error {
	query := `DELETE FROM sessions WHERE id = $1;`
	_, err := s.pool.Exec(ctx, query, id)
	return err
}

func (s *PostgresStore) DeleteUserSessions(ctx context.Context, userID uuid.UUID) error {
	query := `DELETE FROM sessions WHERE user_id = $1;`
	_, err := s.pool.Exec(ctx, query, userID)
	return err
}

func (s *PostgresStore) CreateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	c := &Credential{}
	query := `
		INSERT INTO credentials (id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at)
		VALUES (COALESCE(NULLIF($1, '00000000-0000-0000-0000-000000000000'::uuid), gen_random_uuid()), $2, $3, $4, $5, $6, NOW(), NOW())
		RETURNING id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at;
	`
	err := s.pool.QueryRow(ctx, query, id, userID, string(credType), name, encryptedPayload, nonce).Scan(
		&c.ID, &c.UserID, &c.Type, &c.Name, &c.EncryptedPayload, &c.Nonce, &c.CreatedAt, &c.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return c, nil
}

func (s *PostgresStore) ListCredentialsMetadata(ctx context.Context, userID uuid.UUID) ([]*CredentialMetadata, error) {
	query := `
		SELECT id, user_id, type, name, created_at, updated_at
		FROM credentials
		WHERE user_id = $1
		ORDER BY updated_at DESC;
	`
	rows, err := s.pool.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*CredentialMetadata
	for rows.Next() {
		m := &CredentialMetadata{}
		if err := rows.Scan(&m.ID, &m.UserID, &m.Type, &m.Name, &m.CreatedAt, &m.UpdatedAt); err != nil {
			return nil, err
		}
		result = append(result, m)
	}
	return result, rows.Err()
}

func (s *PostgresStore) GetCredentialForDecryption(ctx context.Context, id, userID uuid.UUID) (*Credential, error) {
	c := &Credential{}
	query := `
		SELECT id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at
		FROM credentials
		WHERE id = $1 AND user_id = $2;
	`
	err := s.pool.QueryRow(ctx, query, id, userID).Scan(
		&c.ID, &c.UserID, &c.Type, &c.Name, &c.EncryptedPayload, &c.Nonce, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return c, nil
}

func (s *PostgresStore) UpdateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	c := &Credential{}
	query := `
		UPDATE credentials
		SET type = $3, name = $4, encrypted_payload = $5, nonce = $6, updated_at = NOW()
		WHERE id = $1 AND user_id = $2
		RETURNING id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at;
	`
	err := s.pool.QueryRow(ctx, query, id, userID, string(credType), name, encryptedPayload, nonce).Scan(
		&c.ID, &c.UserID, &c.Type, &c.Name, &c.EncryptedPayload, &c.Nonce, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return c, nil
}

func (s *PostgresStore) DeleteCredential(ctx context.Context, id, userID uuid.UUID) error {
	query := `DELETE FROM credentials WHERE id = $1 AND user_id = $2;`
	tag, err := s.pool.Exec(ctx, query, id, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PostgresStore) CreateRecoveryCode(ctx context.Context, id, userID uuid.UUID, codeHash string) (*RecoveryCode, error) {
	rc := &RecoveryCode{}
	query := `
		INSERT INTO recovery_codes (id, user_id, code_hash, created_at)
		VALUES (COALESCE(NULLIF($1, '00000000-0000-0000-0000-000000000000'::uuid), gen_random_uuid()), $2, $3, NOW())
		RETURNING id, user_id, code_hash, used_at, created_at;
	`
	err := s.pool.QueryRow(ctx, query, id, userID, codeHash).Scan(
		&rc.ID, &rc.UserID, &rc.CodeHash, &rc.UsedAt, &rc.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return rc, nil
}

func (s *PostgresStore) ListActiveRecoveryCodes(ctx context.Context, userID uuid.UUID) ([]*RecoveryCode, error) {
	query := `
		SELECT id, user_id, code_hash, used_at, created_at
		FROM recovery_codes
		WHERE user_id = $1 AND used_at IS NULL;
	`
	rows, err := s.pool.Query(ctx, query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*RecoveryCode
	for rows.Next() {
		rc := &RecoveryCode{}
		if err := rows.Scan(&rc.ID, &rc.UserID, &rc.CodeHash, &rc.UsedAt, &rc.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, rc)
	}
	return list, rows.Err()
}

func (s *PostgresStore) MarkRecoveryCodeUsed(ctx context.Context, id uuid.UUID) error {
	query := `UPDATE recovery_codes SET used_at = NOW() WHERE id = $1;`
	tag, err := s.pool.Exec(ctx, query, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (s *PostgresStore) DeleteUserRecoveryCodes(ctx context.Context, userID uuid.UUID) error {
	query := `DELETE FROM recovery_codes WHERE user_id = $1;`
	_, err := s.pool.Exec(ctx, query, userID)
	return err
}

func (s *PostgresStore) CreateAuditEvent(ctx context.Context, id uuid.UUID, userID, credID *uuid.UUID, eventType, ip, ua string, metadata json.RawMessage) (*AuditEvent, error) {
	ev := &AuditEvent{}
	if metadata == nil {
		metadata = json.RawMessage(`{}`)
	}
	query := `
		INSERT INTO audit_events (id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at)
		VALUES (COALESCE(NULLIF($1, '00000000-0000-0000-0000-000000000000'::uuid), gen_random_uuid()), $2, $3, $4, $5, $6, $7, NOW())
		RETURNING id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at;
	`
	err := s.pool.QueryRow(ctx, query, id, userID, credID, eventType, ip, ua, metadata).Scan(
		&ev.ID, &ev.UserID, &ev.CredentialID, &ev.EventType, &ev.IPAddress, &ev.UserAgent, &ev.Metadata, &ev.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return ev, nil
}

func (s *PostgresStore) ListAuditEventsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]*AuditEvent, error) {
	query := `
		SELECT id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at
		FROM audit_events
		WHERE user_id = $1
		ORDER BY created_at DESC
		LIMIT $2 OFFSET $3;
	`
	rows, err := s.pool.Query(ctx, query, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*AuditEvent
	for rows.Next() {
		ev := &AuditEvent{}
		if err := rows.Scan(&ev.ID, &ev.UserID, &ev.CredentialID, &ev.EventType, &ev.IPAddress, &ev.UserAgent, &ev.Metadata, &ev.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, ev)
	}
	return result, rows.Err()
}
