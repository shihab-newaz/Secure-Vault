package recovery

import (
	"context"
	"testing"
	"time"

	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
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

func TestRecovery_GenerateAndRecover(t *testing.T) {
	store := database.NewMemoryStore()
	auditSvc := audit.NewService(store)
	svc := NewService(store, auditSvc)
	ctx := context.Background()

	// Setup initial user
	initHash, err := auth.HashPassword("InitialPassword123!", testFastArgon)
	require.NoError(t, err)

	user, err := store.CreateUser(ctx, "recovery_user@example.com", initHash)
	require.NoError(t, err)

	// Create an active session to test session revocation
	sessID := "active_session_hash_123"
	_, err = store.CreateSession(ctx, sessID, user.ID, "127.0.0.1", "agent", time.Now().Add(24*time.Hour))
	require.NoError(t, err)

	// Generate batch of 8 codes
	codes, err := svc.GenerateBatch(ctx, user.ID)
	require.NoError(t, err)
	assert.Len(t, codes, 8)

	// Invariant: codes have format XXXX-XXXX-XXXX
	for _, code := range codes {
		assert.Len(t, code, 14) // 12 chars + 2 hyphens
	}

	// Negative test: invalid recovery code rejected
	err = svc.RecoverAccount(ctx, "recovery_user@example.com", "INVALID-CODE-1234", "NewSecretPass456!", "127.0.0.1", "agent")
	assert.ErrorIs(t, err, ErrInvalidRecoveryCode)

	// Positive test: first code works
	firstCode := codes[0]
	err = svc.RecoverAccount(ctx, "recovery_user@example.com", firstCode, "NewSecretPass456!", "127.0.0.1", "agent")
	require.NoError(t, err)

	// Verify password changed
	updatedUser, err := store.GetUserByID(ctx, user.ID)
	require.NoError(t, err)
	valid, err := auth.VerifyPassword("NewSecretPass456!", updatedUser.PasswordHash)
	require.NoError(t, err)
	assert.True(t, valid)

	// Verify old session revoked
	_, err = store.GetSessionByID(ctx, sessID)
	assert.ErrorIs(t, err, database.ErrNotFound, "All sessions must be terminated upon account recovery")

	// Negative test: reused recovery code fails (one-time use invariant)
	err = svc.RecoverAccount(ctx, "recovery_user@example.com", firstCode, "AnotherPass789!", "127.0.0.1", "agent")
	assert.ErrorIs(t, err, ErrInvalidRecoveryCode, "Reusing a consumed recovery code must fail")
}
