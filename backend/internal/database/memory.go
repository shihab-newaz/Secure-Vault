package database

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// MemoryStore provides a high-performance in-memory implementation of Store for testing and offline development.
type MemoryStore struct {
	mu            sync.RWMutex
	users         map[uuid.UUID]*User
	usersByEmail  map[string]uuid.UUID
	sessions      map[string]*Session
	credentials   map[uuid.UUID]*Credential
	recoveryCodes map[uuid.UUID]*RecoveryCode
	auditEvents   []*AuditEvent
}

// NewMemoryStore creates a clean initialized MemoryStore.
func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		users:         make(map[uuid.UUID]*User),
		usersByEmail:  make(map[string]uuid.UUID),
		sessions:      make(map[string]*Session),
		credentials:   make(map[uuid.UUID]*Credential),
		recoveryCodes: make(map[uuid.UUID]*RecoveryCode),
		auditEvents:   make([]*AuditEvent, 0),
	}
}

func (m *MemoryStore) Ping(ctx context.Context) error {
	return nil
}

func (m *MemoryStore) Close() {}

func (m *MemoryStore) CreateUser(ctx context.Context, email, passwordHash string) (*User, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	normalized := strings.ToLower(strings.TrimSpace(email))
	if _, exists := m.usersByEmail[normalized]; exists {
		return nil, ErrDuplicateEmail
	}

	u := &User{
		ID:           uuid.New(),
		Email:        normalized,
		PasswordHash: passwordHash,
		CreatedAt:    time.Now().UTC(),
		UpdatedAt:    time.Now().UTC(),
	}

	m.users[u.ID] = u
	m.usersByEmail[normalized] = u.ID
	return u, nil
}

func (m *MemoryStore) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	normalized := strings.ToLower(strings.TrimSpace(email))
	id, exists := m.usersByEmail[normalized]
	if !exists {
		return nil, ErrNotFound
	}
	u, ok := m.users[id]
	if !ok {
		return nil, ErrNotFound
	}
	// Return copy
	cpy := *u
	return &cpy, nil
}

func (m *MemoryStore) GetUserByID(ctx context.Context, id uuid.UUID) (*User, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	u, ok := m.users[id]
	if !ok {
		return nil, ErrNotFound
	}
	cpy := *u
	return &cpy, nil
}

func (m *MemoryStore) UpdateUserPassword(ctx context.Context, id uuid.UUID, newPasswordHash string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}
	u.PasswordHash = newPasswordHash
	u.UpdatedAt = time.Now().UTC()
	return nil
}

func (m *MemoryStore) CountUsers(ctx context.Context) (int64, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return int64(len(m.users)), nil
}

func (m *MemoryStore) DeleteUser(ctx context.Context, id uuid.UUID) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	u, ok := m.users[id]
	if !ok {
		return ErrNotFound
	}

	delete(m.usersByEmail, u.Email)
	delete(m.users, id)

	// Cascade sessions
	for sID, s := range m.sessions {
		if s.UserID == id {
			delete(m.sessions, sID)
		}
	}

	// Cascade credentials
	for cID, c := range m.credentials {
		if c.UserID == id {
			delete(m.credentials, cID)
		}
	}

	// Cascade recovery codes
	for rID, r := range m.recoveryCodes {
		if r.UserID == id {
			delete(m.recoveryCodes, rID)
		}
	}

	return nil
}

func (m *MemoryStore) CreateSession(ctx context.Context, id string, userID uuid.UUID, ip, ua string, expiresAt time.Time) (*Session, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	s := &Session{
		ID:           id,
		UserID:       userID,
		IPAddress:    ip,
		UserAgent:    ua,
		ExpiresAt:    expiresAt,
		CreatedAt:    time.Now().UTC(),
		LastActiveAt: time.Now().UTC(),
	}
	m.sessions[id] = s
	return s, nil
}

func (m *MemoryStore) GetSessionByID(ctx context.Context, id string) (*Session, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	s, ok := m.sessions[id]
	if !ok || time.Now().UTC().After(s.ExpiresAt) {
		return nil, ErrNotFound
	}
	cpy := *s
	return &cpy, nil
}

func (m *MemoryStore) UpdateSessionActivity(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	s, ok := m.sessions[id]
	if !ok {
		return ErrNotFound
	}
	s.LastActiveAt = time.Now().UTC()
	return nil
}

func (m *MemoryStore) DeleteSession(ctx context.Context, id string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, id)
	return nil
}

func (m *MemoryStore) DeleteUserSessions(ctx context.Context, userID uuid.UUID) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	for sID, s := range m.sessions {
		if s.UserID == userID {
			delete(m.sessions, sID)
		}
	}
	return nil
}

func (m *MemoryStore) CreateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if id == uuid.Nil {
		id = uuid.New()
	}

	c := &Credential{
		ID:               id,
		UserID:           userID,
		Type:             credType,
		Name:             name,
		EncryptedPayload: encryptedPayload,
		Nonce:            nonce,
		CreatedAt:        time.Now().UTC(),
		UpdatedAt:        time.Now().UTC(),
	}
	m.credentials[c.ID] = c
	return c, nil
}

func (m *MemoryStore) ListCredentialsMetadata(ctx context.Context, userID uuid.UUID) ([]*CredentialMetadata, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	var result []*CredentialMetadata
	for _, c := range m.credentials {
		if c.UserID == userID {
			result = append(result, &CredentialMetadata{
				ID:        c.ID,
				UserID:    c.UserID,
				Type:      c.Type,
				Name:      c.Name,
				CreatedAt: c.CreatedAt,
				UpdatedAt: c.UpdatedAt,
			})
		}
	}

	// Sort by UpdatedAt desc
	sort.Slice(result, func(i, j int) bool {
		return result[i].UpdatedAt.After(result[j].UpdatedAt)
	})

	return result, nil
}

func (m *MemoryStore) GetCredentialForDecryption(ctx context.Context, id, userID uuid.UUID) (*Credential, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	c, ok := m.credentials[id]
	if !ok || c.UserID != userID {
		return nil, ErrNotFound
	}
	cpy := *c
	return &cpy, nil
}

func (m *MemoryStore) UpdateCredential(ctx context.Context, id, userID uuid.UUID, credType CredentialType, name, encryptedPayload, nonce string) (*Credential, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	c, ok := m.credentials[id]
	if !ok || c.UserID != userID {
		return nil, ErrNotFound
	}

	c.Type = credType
	c.Name = name
	c.EncryptedPayload = encryptedPayload
	c.Nonce = nonce
	c.UpdatedAt = time.Now().UTC()

	cpy := *c
	return &cpy, nil
}

func (m *MemoryStore) DeleteCredential(ctx context.Context, id, userID uuid.UUID) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	c, ok := m.credentials[id]
	if !ok || c.UserID != userID {
		return ErrNotFound
	}

	delete(m.credentials, id)
	return nil
}

func (m *MemoryStore) CreateRecoveryCode(ctx context.Context, id, userID uuid.UUID, codeHash string) (*RecoveryCode, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if id == uuid.Nil {
		id = uuid.New()
	}

	rc := &RecoveryCode{
		ID:        id,
		UserID:    userID,
		CodeHash:  codeHash,
		CreatedAt: time.Now().UTC(),
	}
	m.recoveryCodes[id] = rc
	return rc, nil
}

func (m *MemoryStore) ListActiveRecoveryCodes(ctx context.Context, userID uuid.UUID) ([]*RecoveryCode, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	var list []*RecoveryCode
	for _, rc := range m.recoveryCodes {
		if rc.UserID == userID && rc.UsedAt == nil {
			cpy := *rc
			list = append(list, &cpy)
		}
	}
	return list, nil
}

func (m *MemoryStore) MarkRecoveryCodeUsed(ctx context.Context, id uuid.UUID) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	rc, ok := m.recoveryCodes[id]
	if !ok {
		return ErrNotFound
	}
	now := time.Now().UTC()
	rc.UsedAt = &now
	return nil
}

func (m *MemoryStore) DeleteUserRecoveryCodes(ctx context.Context, userID uuid.UUID) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	for id, rc := range m.recoveryCodes {
		if rc.UserID == userID {
			delete(m.recoveryCodes, id)
		}
	}
	return nil
}

func (m *MemoryStore) CreateAuditEvent(ctx context.Context, id uuid.UUID, userID, credID *uuid.UUID, eventType, ip, ua string, metadata json.RawMessage) (*AuditEvent, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if id == uuid.Nil {
		id = uuid.New()
	}

	if metadata == nil {
		metadata = json.RawMessage(`{}`)
	}

	event := &AuditEvent{
		ID:           id,
		UserID:       userID,
		CredentialID: credID,
		EventType:    eventType,
		IPAddress:    ip,
		UserAgent:    ua,
		Metadata:     metadata,
		CreatedAt:    time.Now().UTC(),
	}

	m.auditEvents = append(m.auditEvents, event)
	return event, nil
}

func (m *MemoryStore) ListAuditEventsByUser(ctx context.Context, userID uuid.UUID, limit, offset int) ([]*AuditEvent, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()

	var filtered []*AuditEvent
	for i := len(m.auditEvents) - 1; i >= 0; i-- {
		ev := m.auditEvents[i]
		if ev.UserID != nil && *ev.UserID == userID {
			filtered = append(filtered, ev)
		}
	}

	if offset >= len(filtered) {
		return []*AuditEvent{}, nil
	}

	end := offset + limit
	if end > len(filtered) {
		end = len(filtered)
	}

	return filtered[offset:end], nil
}
