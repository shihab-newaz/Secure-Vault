package credential

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
	"github.com/securevault/securevault/backend/internal/crypto"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var testFastArgon = &auth.Argon2idParams{
	Memory:      8 * 1024,
	Iterations:  1,
	Parallelism: 2,
	SaltLength:  16,
	KeyLength:   32,
}

func setupTestService(t *testing.T) (*Service, database.Store, *audit.Service, uuid.UUID, string) {
	store := database.NewMemoryStore()

	key := make([]byte, 32)
	_, err := rand.Read(key)
	require.NoError(t, err)

	cipherEngine, err := crypto.NewCipherEngine(key)
	require.NoError(t, err)

	auditSvc := audit.NewService(store)
	credSvc := NewService(store, cipherEngine, auditSvc)

	// Create a test user
	rawPassword := "CorrectPassword123!"
	hash, err := auth.HashPassword(rawPassword, testFastArgon)
	require.NoError(t, err)

	user, err := store.CreateUser(context.Background(), "user@example.com", hash)
	require.NoError(t, err)

	return credSvc, store, auditSvc, user.ID, rawPassword
}

func TestCredential_CreateAndListMetadataMasking(t *testing.T) {
	svc, _, _, userID, _ := setupTestService(t)
	ctx := context.Background()

	payload := map[string]interface{}{
		"url":      "https://github.com",
		"username": "octocat",
		"password": "super_secret_github_password",
		"notes":    "Personal development account",
	}

	created, err := svc.Create(ctx, userID, database.CredentialTypeWebsite, "GitHub", payload, "127.0.0.1", "test-agent")
	require.NoError(t, err)
	assert.Equal(t, "GitHub", created.Name)
	assert.Equal(t, database.CredentialTypeWebsite, created.Type)

	// Invariant: List metadata must never contain secrets or ciphertexts
	list, err := svc.List(ctx, userID)
	require.NoError(t, err)
	require.Len(t, list, 1)
	assert.Equal(t, created.ID, list[0].ID)
	assert.Equal(t, "GitHub", list[0].Name)

	// GetMasked must mask password
	detail, err := svc.GetMasked(ctx, created.ID, userID)
	require.NoError(t, err)
	assert.Equal(t, "octocat", detail.Payload["username"])
	assert.Equal(t, "••••••••••••", detail.Payload["password"], "Password must be masked in default details view")
}

func TestCredential_RevealRequiresPasswordReAuth(t *testing.T) {
	svc, store, _, userID, correctPassword := setupTestService(t)
	ctx := context.Background()

	payload := map[string]interface{}{
		"provider":   "Stripe",
		"api_key":    "pk_test_12345",
		"api_secret": "sk_live_very_secret_key_9999",
	}

	created, err := svc.Create(ctx, userID, database.CredentialTypeAPI, "Stripe Payments", payload, "127.0.0.1", "agent")
	require.NoError(t, err)

	// 1. Negative Test: Wrong password cannot reveal secret
	_, err = svc.RevealField(ctx, created.ID, userID, "api_secret", "IncorrectPassword!", "127.0.0.1", "agent")
	assert.ErrorIs(t, err, ErrUnauthorized, "Wrong password must be rejected")

	// Verify failed reveal was audited
	events, err := store.ListAuditEventsByUser(ctx, userID, 10, 0)
	require.NoError(t, err)
	require.NotEmpty(t, events)
	assert.Equal(t, audit.EventSecretRevealFailed, events[0].EventType)

	// 2. Positive Test: Correct password reveals secret
	revealed, err := svc.RevealField(ctx, created.ID, userID, "api_secret", correctPassword, "127.0.0.1", "agent")
	require.NoError(t, err)
	assert.Equal(t, "sk_live_very_secret_key_9999", revealed)

	// Verify successful reveal was audited WITHOUT secret value
	eventsAfter, err := store.ListAuditEventsByUser(ctx, userID, 10, 0)
	require.NoError(t, err)
	assert.Equal(t, audit.EventSecretRevealed, eventsAfter[0].EventType)

	var meta map[string]interface{}
	err = json.Unmarshal(eventsAfter[0].Metadata, &meta)
	require.NoError(t, err)
	assert.NotContains(t, string(eventsAfter[0].Metadata), "sk_live_very_secret_key_9999")
}

func TestCredential_CrossUserIsolation(t *testing.T) {
	svc, _, _, userA, _ := setupTestService(t)
	userB := uuid.New()
	ctx := context.Background()

	payload := map[string]interface{}{
		"secret": "user_a_private_data",
	}

	created, err := svc.Create(ctx, userA, database.CredentialTypeGeneric, "Secret Notes", payload, "127.0.0.1", "agent")
	require.NoError(t, err)

	// User B tries to view or decrypt User A's credential
	_, err = svc.GetMasked(ctx, created.ID, userB)
	assert.ErrorIs(t, err, database.ErrNotFound, "User B must not be able to locate or inspect User A's credential")

	_, err = svc.CopyField(ctx, created.ID, userB, "secret", "any-password", "127.0.0.1", "agent")
	assert.Error(t, err)
}

func TestCredential_CopySecretAuditedWithoutSecretValue(t *testing.T) {
	svc, store, _, userID, password := setupTestService(t)
	ctx := context.Background()

	payload := map[string]interface{}{
		"username": "dbadmin",
		"password": "db_super_password_456!",
		"engine":   "PostgreSQL",
	}

	created, err := svc.Create(ctx, userID, database.CredentialTypeDatabase, "Main Postgres", payload, "127.0.0.1", "agent")
	require.NoError(t, err)

	_, err = svc.CopyField(ctx, created.ID, userID, "password", "wrong-password", "127.0.0.1", "agent")
	assert.ErrorIs(t, err, ErrUnauthorized)

	val, err := svc.CopyField(ctx, created.ID, userID, "password", password, "127.0.0.1", "agent")
	require.NoError(t, err)
	assert.Equal(t, "db_super_password_456!", val)

	// Inspect audit log: SECRET_COPIED must be logged, but the secret itself must NOT appear
	events, err := store.ListAuditEventsByUser(ctx, userID, 10, 0)
	require.NoError(t, err)
	assert.Equal(t, audit.EventSecretCopied, events[0].EventType)

	var meta map[string]interface{}
	err = json.Unmarshal(events[0].Metadata, &meta)
	require.NoError(t, err)
	assert.Equal(t, "password", meta["field_copied"])
	assert.NotContains(t, string(events[0].Metadata), "db_super_password_456!")
}

func TestCredential_UpdateOmittedSecretPreservesValue(t *testing.T) {
	svc, _, _, userID, password := setupTestService(t)
	ctx := context.Background()
	created, err := svc.Create(ctx, userID, database.CredentialTypeWebsite, "Original", map[string]interface{}{
		"url": "https://example.com", "username": "alice", "password": "original-secret",
	}, "127.0.0.1", "agent")
	require.NoError(t, err)

	_, err = svc.Update(ctx, created.ID, userID, database.CredentialTypeWebsite, "Renamed", map[string]interface{}{
		"url": "https://example.org", "username": "alice-updated",
	}, "127.0.0.1", "agent")
	require.NoError(t, err)

	value, err := svc.RevealField(ctx, created.ID, userID, "password", password, "127.0.0.1", "agent")
	require.NoError(t, err)
	assert.Equal(t, "original-secret", value)
}

func TestCredential_UpdateRejectsMaskedSecret(t *testing.T) {
	svc, _, _, userID, _ := setupTestService(t)
	ctx := context.Background()
	created, err := svc.Create(ctx, userID, database.CredentialTypeGeneric, "Original", map[string]interface{}{
		"username": "alice", "secret": "original-secret",
	}, "127.0.0.1", "agent")
	require.NoError(t, err)

	_, err = svc.Update(ctx, created.ID, userID, database.CredentialTypeGeneric, "Original", map[string]interface{}{
		"secret": "••••••••••••",
	}, "127.0.0.1", "agent")
	assert.ErrorIs(t, err, ErrMaskedSecret)
}
