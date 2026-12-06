package database

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite" // pure-Go SQLite driver; keeps CGO_ENABLED=0 builds working
)

// SQLiteStore implements Store on a single local SQLite file. It is intended for
// the single-user desktop build, where running PostgreSQL is not practical.
// Credential payloads are still AES-256-GCM encrypted by the credential service
// before they reach this layer, exactly as with PostgresStore.
type SQLiteStore struct {
	db *sql.DB
}

// NewSQLiteStore opens (creating if needed) the SQLite database at path. The
// parent directory is created with 0700 and the file with 0600 so that other
// local accounts cannot read the vault.
func NewSQLiteStore(ctx context.Context, path string) (*SQLiteStore, error) {
	if strings.TrimSpace(path) == "" {
		return nil, errors.New("sqlite path must not be empty")
	}
	absPath, err := filepath.Abs(path)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve sqlite path: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(absPath), 0o700); err != nil {
		return nil, fmt.Errorf("failed to create sqlite directory: %w", err)
	}
	f, err := os.OpenFile(absPath, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, fmt.Errorf("failed to create sqlite file: %w", err)
	}
	_ = f.Close()
	// Tighten permissions on a file that may have been created earlier with a looser mode.
	_ = os.Chmod(absPath, 0o600)

	q := url.Values{}
	q.Add("_pragma", "foreign_keys(1)")
	q.Add("_pragma", "journal_mode(WAL)")
	q.Add("_pragma", "busy_timeout(5000)")
	q.Add("_pragma", "secure_delete(1)")
	q.Set("_txlock", "immediate")
	dsn := "file:" + filepath.ToSlash(absPath) + "?" + q.Encode()

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("failed to open sqlite database: %w", err)
	}
	// A single connection serialises writes and avoids SQLITE_BUSY in a single-user app.
	db.SetMaxOpenConns(1)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("failed to ping sqlite database: %w", err)
	}
	return &SQLiteStore{db: db}, nil
}

func (s *SQLiteStore) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

func (s *SQLiteStore) Close() {
	if s.db != nil {
		_ = s.db.Close()
	}
}

// AutoMigrate creates the schema. It mirrors the PostgreSQL schema, including the
// single-owner constraint. Timestamps are stored as UTC RFC 3339 text.
func (s *SQLiteStore) AutoMigrate(ctx context.Context) error {
	const schema = `
	CREATE TABLE IF NOT EXISTS users (
		id TEXT PRIMARY KEY,
		email TEXT NOT NULL UNIQUE,
		password_hash TEXT NOT NULL,
		singleton INTEGER NOT NULL DEFAULT 1,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_owner ON users(singleton);

	CREATE TABLE IF NOT EXISTS sessions (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		ip_address TEXT,
		user_agent TEXT,
		expires_at TEXT NOT NULL,
		created_at TEXT NOT NULL,
		last_active_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

	CREATE TABLE IF NOT EXISTS credentials (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		type TEXT NOT NULL,
		name TEXT NOT NULL,
		encrypted_payload TEXT NOT NULL,
		nonce TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_credentials_user_id ON credentials(user_id);

	CREATE TABLE IF NOT EXISTS recovery_codes (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		code_hash TEXT NOT NULL,
		used_at TEXT,
		created_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON recovery_codes(user_id);

	CREATE TABLE IF NOT EXISTS audit_events (
		id TEXT PRIMARY KEY,
		user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
		credential_id TEXT REFERENCES credentials(id) ON DELETE SET NULL,
		event_type TEXT NOT NULL,
		ip_address TEXT,
		user_agent TEXT,
		metadata TEXT NOT NULL DEFAULT '{}',
		created_at TEXT NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_audit_events_user_id ON audit_events(user_id);
	CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);
	`
	_, err := s.db.ExecContext(ctx, schema)
	return err
}

// --- time helpers ---------------------------------------------------------

// sqliteTimeLayout has fixed-width fractional seconds so lexical ordering in
// ORDER BY matches chronological ordering.
const sqliteTimeLayout = "2006-01-02T15:04:05.000000000Z"

func fmtTime(t time.Time) string { return t.UTC().Format(sqliteTimeLayout) }

func nowText() string { return fmtTime(time.Now()) }

func parseTime(v string) (time.Time, error) {
	t, err := time.Parse(sqliteTimeLayout, v)
	if err != nil {
		return time.Parse(time.RFC3339Nano, v)
	}
	return t, nil
}

func idOrNew(id uuid.UUID) uuid.UUID {
	if id == uuid.Nil {
		return uuid.New()
	}
	return id
}

func rowsAffected(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// --- users ----------------------------------------------------------------

func (s *SQLiteStore) CreateUser(ctx context.Context, email, passwordHash string) (*User, error) {
	now := time.Now().UTC()
	u := &User{ID: uuid.New(), Email: email, PasswordHash: passwordHash, CreatedAt: now, UpdatedAt: now}
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO users (id, email, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
		u.ID.String(), email, passwordHash, fmtTime(now), fmtTime(now))
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE constraint failed: users.email") {
			return nil, ErrDuplicateEmail
		}
		return nil, fmt.Errorf("failed to create user: %w", err)
	}
	return u, nil
}

func (s *SQLiteStore) scanUser(row *sql.Row) (*User, error) {
	var (
		u                User
		id               string
		created, updated string
	)
	if err := row.Scan(&id, &u.Email, &u.PasswordHash, &created, &updated); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var err error
	if u.ID, err = uuid.Parse(id); err != nil {
		return nil, err
	}
	if u.CreatedAt, err = parseTime(created); err != nil {
		return nil, err
	}
	if u.UpdatedAt, err = parseTime(updated); err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *SQLiteStore) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return s.scanUser(s.db.QueryRowContext(ctx,
		`SELECT id, email, password_hash, created_at, updated_at FROM users WHERE email = ?`, email))
}

func (s *SQLiteStore) GetUserByID(ctx context.Context, id uuid.UUID) (*User, error) {
	return s.scanUser(s.db.QueryRowContext(ctx,
		`SELECT id, email, password_hash, created_at, updated_at FROM users WHERE id = ?`, id.String()))
}

func (s *SQLiteStore) UpdateUserPassword(ctx context.Context, id uuid.UUID, newPasswordHash string) error {
	return rowsAffected(s.db.ExecContext(ctx,
		`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`, newPasswordHash, nowText(), id.String()))
}

func (s *SQLiteStore) CountUsers(ctx context.Context) (int64, error) {
	var n int64
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

func (s *SQLiteStore) DeleteUser(ctx context.Context, id uuid.UUID) error {
	return rowsAffected(s.db.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id.String()))
}

// --- sessions -------------------------------------------------------------

func (s *SQLiteStore) CreateSession(ctx context.Context, id string, userID uuid.UUID, ip, ua string, expiresAt time.Time) (*Session, error) {
	now := time.Now().UTC()
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO sessions (id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		id, userID.String(), ip, ua, fmtTime(expiresAt), fmtTime(now), fmtTime(now))
	if err != nil {
		return nil, err
	}
	return &Session{ID: id, UserID: userID, IPAddress: ip, UserAgent: ua, ExpiresAt: expiresAt.UTC(), CreatedAt: now, LastActiveAt: now}, nil
}

func (s *SQLiteStore) GetSessionByID(ctx context.Context, id string) (*Session, error) {
	var (
		sess                         Session
		userID                       string
		ip, ua                       sql.NullString
		expires, created, lastActive string
	)
	err := s.db.QueryRowContext(ctx,
		`SELECT id, user_id, ip_address, user_agent, expires_at, created_at, last_active_at FROM sessions WHERE id = ?`, id).
		Scan(&sess.ID, &userID, &ip, &ua, &expires, &created, &lastActive)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if sess.UserID, err = uuid.Parse(userID); err != nil {
		return nil, err
	}
	sess.IPAddress, sess.UserAgent = ip.String, ua.String
	if sess.ExpiresAt, err = parseTime(expires); err != nil {
		return nil, err
	}
	// Expiry is evaluated in Go rather than SQL so it never depends on text collation.
	if !sess.ExpiresAt.After(time.Now()) {
		return nil, ErrNotFound
	}
	if sess.CreatedAt, err = parseTime(created); err != nil {
		return nil, err
	}
	if sess.LastActiveAt, err = parseTime(lastActive); err != nil {
		return nil, err
	}
	return &sess, nil
}

func (s *SQLiteStore) UpdateSessionActivity(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE sessions SET last_active_at = ? WHERE id = ?`, nowText(), id)
	return err
}

func (s *SQLiteStore) DeleteSession(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE id = ?`, id)
	return err
}

func (s *SQLiteStore) DeleteUserSessions(ctx context.Context, userID uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, userID.String())
	return err
}

// --- credentials ----------------------------------------------------------

type rowScanner interface{ Scan(dest ...any) error }

func scanCredential(r rowScanner) (*Credential, error) {
	var (
		c                Credential
		id, userID, typ  string
		created, updated string
	)
	if err := r.Scan(&id, &userID, &typ, &c.Name, &c.EncryptedPayload, &c.Nonce, &created, &updated); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	var err error
	if c.ID, err = uuid.Parse(id); err != nil {
		return nil, err
	}
	if c.UserID, err = uuid.Parse(userID); err != nil {
		return nil, err
	}
	c.Type = CredentialType(typ)
	if c.CreatedAt, err = parseTime(created); err != nil {
		return nil, err
	}
	if c.UpdatedAt, err = parseTime(updated); err != nil {
		return nil, err
	}
	return &c, nil
}

const credentialColumns = `id, user_id, type, name, encrypted_payload, nonce, created_at, updated_at`

func (s *SQLiteStore) CreateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	id = idOrNew(id)
	now := nowText()
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO credentials (`+credentialColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		id.String(), userID.String(), string(credType), name, encryptedPayload, nonce, now, now); err != nil {
		return nil, err
	}
	return s.GetCredentialForDecryption(ctx, id, userID)
}

func (s *SQLiteStore) ListCredentialsMetadata(ctx context.Context, userID uuid.UUID) ([]*CredentialMetadata, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, user_id, type, name, created_at, updated_at FROM credentials WHERE user_id = ? ORDER BY updated_at DESC`,
		userID.String())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*CredentialMetadata
	for rows.Next() {
		var (
			m                         CredentialMetadata
			id, uid, typ, created, up string
		)
		if err := rows.Scan(&id, &uid, &typ, &m.Name, &created, &up); err != nil {
			return nil, err
		}
		if m.ID, err = uuid.Parse(id); err != nil {
			return nil, err
		}
		if m.UserID, err = uuid.Parse(uid); err != nil {
			return nil, err
		}
		m.Type = CredentialType(typ)
		if m.CreatedAt, err = parseTime(created); err != nil {
			return nil, err
		}
		if m.UpdatedAt, err = parseTime(up); err != nil {
			return nil, err
		}
		result = append(result, &m)
	}
	return result, rows.Err()
}

func (s *SQLiteStore) GetCredentialForDecryption(ctx context.Context, id, userID uuid.UUID) (*Credential, error) {
	return scanCredential(s.db.QueryRowContext(ctx,
		`SELECT `+credentialColumns+` FROM credentials WHERE id = ? AND user_id = ?`, id.String(), userID.String()))
}

func (s *SQLiteStore) UpdateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	err := rowsAffected(s.db.ExecContext(ctx,
		`UPDATE credentials SET type = ?, name = ?, encrypted_payload = ?, nonce = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
		string(credType), name, encryptedPayload, nonce, nowText(), id.String(), userID.String()))
	if err != nil {
		return nil, err
	}
	return s.GetCredentialForDecryption(ctx, id, userID)
}

func (s *SQLiteStore) DeleteCredential(ctx context.Context, id, userID uuid.UUID) error {
	return rowsAffected(s.db.ExecContext(ctx,
		`DELETE FROM credentials WHERE id = ? AND user_id = ?`, id.String(), userID.String()))
}

// --- recovery codes -------------------------------------------------------

func scanRecoveryCode(r rowScanner) (*RecoveryCode, error) {
	var (
		rc               RecoveryCode
		id, uid, created string
		used             sql.NullString
	)
	if err := r.Scan(&id, &uid, &rc.CodeHash, &used, &created); err != nil {
		return nil, err
	}
	var err error
	if rc.ID, err = uuid.Parse(id); err != nil {
		return nil, err
	}
	if rc.UserID, err = uuid.Parse(uid); err != nil {
		return nil, err
	}
	if used.Valid {
		t, err := parseTime(used.String)
		if err != nil {
			return nil, err
		}
		rc.UsedAt = &t
	}
	if rc.CreatedAt, err = parseTime(created); err != nil {
		return nil, err
	}
	return &rc, nil
}

func (s *SQLiteStore) CreateRecoveryCode(ctx context.Context, id, userID uuid.UUID, codeHash string) (*RecoveryCode, error) {
	id = idOrNew(id)
	now := time.Now().UTC()
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO recovery_codes (id, user_id, code_hash, created_at) VALUES (?, ?, ?, ?)`,
		id.String(), userID.String(), codeHash, fmtTime(now)); err != nil {
		return nil, err
	}
	return &RecoveryCode{ID: id, UserID: userID, CodeHash: codeHash, CreatedAt: now}, nil
}

func (s *SQLiteStore) ListActiveRecoveryCodes(ctx context.Context, userID uuid.UUID) ([]*RecoveryCode, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, user_id, code_hash, used_at, created_at FROM recovery_codes WHERE user_id = ? AND used_at IS NULL`,
		userID.String())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*RecoveryCode
	for rows.Next() {
		rc, err := scanRecoveryCode(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, rc)
	}
	return list, rows.Err()
}

func (s *SQLiteStore) MarkRecoveryCodeUsed(ctx context.Context, id uuid.UUID) error {
	return rowsAffected(s.db.ExecContext(ctx,
		`UPDATE recovery_codes SET used_at = ? WHERE id = ?`, nowText(), id.String()))
}

func (s *SQLiteStore) DeleteUserRecoveryCodes(ctx context.Context, userID uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM recovery_codes WHERE user_id = ?`, userID.String())
	return err
}

// --- audit ----------------------------------------------------------------

func nullableUUID(id *uuid.UUID) any {
	if id == nil {
		return nil
	}
	return id.String()
}

func (s *SQLiteStore) CreateAuditEvent(ctx context.Context, id uuid.UUID, userID, credID *uuid.UUID, eventType, ip, ua string, metadata json.RawMessage) (*AuditEvent, error) {
	id = idOrNew(id)
	if metadata == nil {
		metadata = json.RawMessage(`{}`)
	}
	if !json.Valid(metadata) {
		return nil, errors.New("audit metadata must be valid JSON")
	}
	now := time.Now().UTC()
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO audit_events (id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		id.String(), nullableUUID(userID), nullableUUID(credID), eventType, ip, ua, string(metadata), fmtTime(now)); err != nil {
		return nil, err
	}
	return &AuditEvent{ID: id, UserID: userID, CredentialID: credID, EventType: eventType, IPAddress: ip, UserAgent: ua, Metadata: metadata, CreatedAt: now}, nil
}

func (s *SQLiteStore) ListAuditEventsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]*AuditEvent, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, user_id, credential_id, event_type, ip_address, user_agent, metadata, created_at
		 FROM audit_events WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`,
		userID.String(), limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*AuditEvent
	for rows.Next() {
		var (
			ev               AuditEvent
			id, created, md  string
			uid, cid, ip, ua sql.NullString
		)
		if err := rows.Scan(&id, &uid, &cid, &ev.EventType, &ip, &ua, &md, &created); err != nil {
			return nil, err
		}
		if ev.ID, err = uuid.Parse(id); err != nil {
			return nil, err
		}
		if uid.Valid {
			u, err := uuid.Parse(uid.String)
			if err != nil {
				return nil, err
			}
			ev.UserID = &u
		}
		if cid.Valid {
			c, err := uuid.Parse(cid.String)
			if err != nil {
				return nil, err
			}
			ev.CredentialID = &c
		}
		ev.IPAddress, ev.UserAgent = ip.String, ua.String
		ev.Metadata = json.RawMessage(md)
		if ev.CreatedAt, err = parseTime(created); err != nil {
			return nil, err
		}
		result = append(result, &ev)
	}
	return result, rows.Err()
}

var _ Store = (*SQLiteStore)(nil)
