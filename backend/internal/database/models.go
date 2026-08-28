package database

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/google/uuid"
)

var (
	ErrNotFound       = errors.New("record not found")
	ErrDuplicateEmail = errors.New("email address already in use")
)

type User struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	PasswordHash string    `json:"-"` // Never serialize password hash
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type Session struct {
	ID           string    `json:"id"` // SHA256 token hash
	UserID       uuid.UUID `json:"user_id"`
	IPAddress    string    `json:"ip_address"`
	UserAgent    string    `json:"user_agent"`
	ExpiresAt    time.Time `json:"expires_at"`
	CreatedAt    time.Time `json:"created_at"`
	LastActiveAt time.Time `json:"last_active_at"`
}

type CredentialType string

const (
	CredentialTypeWebsite     CredentialType = "website"
	CredentialTypeApplication CredentialType = "application"
	CredentialTypeAPI         CredentialType = "api"
	CredentialTypeDatabase    CredentialType = "database"
	CredentialTypeGeneric     CredentialType = "generic"
)

// CredentialMetadata is the safe representation used in lists; it contains NO secret data or ciphertext.
type CredentialMetadata struct {
	ID        uuid.UUID      `json:"id"`
	UserID    uuid.UUID      `json:"user_id"`
	Type      CredentialType `json:"type"`
	Name      string         `json:"name"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
}

// Credential represents the persisted database record with AES-256-GCM ciphertext and nonce.
type Credential struct {
	ID               uuid.UUID      `json:"id"`
	UserID           uuid.UUID      `json:"user_id"`
	Type             CredentialType `json:"type"`
	Name             string         `json:"name"`
	EncryptedPayload string         `json:"encrypted_payload"`
	Nonce            string         `json:"nonce"`
	CreatedAt        time.Time      `json:"created_at"`
	UpdatedAt        time.Time      `json:"updated_at"`
}

type RecoveryCode struct {
	ID        uuid.UUID  `json:"id"`
	UserID    uuid.UUID  `json:"user_id"`
	CodeHash  string     `json:"-"`
	UsedAt    *time.Time `json:"used_at"`
	CreatedAt time.Time  `json:"created_at"`
}

type AuditEvent struct {
	ID           uuid.UUID       `json:"id"`
	UserID       *uuid.UUID      `json:"user_id"`
	CredentialID *uuid.UUID      `json:"credential_id"`
	EventType    string          `json:"event_type"`
	IPAddress    string          `json:"ip_address"`
	UserAgent    string          `json:"user_agent"`
	Metadata     json.RawMessage `json:"metadata"`
	CreatedAt    time.Time       `json:"created_at"`
}

// Store defines the persistent storage contract for SecureVault.
type Store interface {
	// Users
	CreateUser(ctx context.Context, email, passwordHash string) (*User, error)
	GetUserByEmail(ctx context.Context, email string) (*User, error)
	GetUserByID(ctx context.Context, id uuid.UUID) (*User, error)
	UpdateUserPassword(ctx context.Context, id uuid.UUID, newPasswordHash string) error
	CountUsers(ctx context.Context) (int64, error)
	DeleteUser(ctx context.Context, id uuid.UUID) error

	// Sessions
	CreateSession(ctx context.Context, id string, userID uuid.UUID, ip, ua string, expiresAt time.Time) (*Session, error)
	GetSessionByID(ctx context.Context, id string) (*Session, error)
	UpdateSessionActivity(ctx context.Context, id string) error
	DeleteSession(ctx context.Context, id string) error
	DeleteUserSessions(ctx context.Context, userID uuid.UUID) error

	// Credentials
	CreateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error)
	ListCredentialsMetadata(ctx context.Context, userID uuid.UUID) ([]*CredentialMetadata, error)
	GetCredentialForDecryption(ctx context.Context, id, userID uuid.UUID) (*Credential, error)
	UpdateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error)
	DeleteCredential(ctx context.Context, id, userID uuid.UUID) error

	// Recovery
	CreateRecoveryCode(ctx context.Context, id, userID uuid.UUID, codeHash string) (*RecoveryCode, error)
	ListActiveRecoveryCodes(ctx context.Context, userID uuid.UUID) ([]*RecoveryCode, error)
	MarkRecoveryCodeUsed(ctx context.Context, id uuid.UUID) error
	DeleteUserRecoveryCodes(ctx context.Context, userID uuid.UUID) error

	// Audit
	CreateAuditEvent(ctx context.Context, id uuid.UUID, userID, credID *uuid.UUID, eventType, ip, ua string, metadata json.RawMessage) (*AuditEvent, error)
	ListAuditEventsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]*AuditEvent, error)

	// Health
	Ping(ctx context.Context) error
	Close()
}
