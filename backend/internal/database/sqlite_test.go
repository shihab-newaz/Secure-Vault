package database

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newTestSQLite(t *testing.T) (*SQLiteStore, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "vault", "vault.db")
	s, err := NewSQLiteStore(context.Background(), path)
	require.NoError(t, err)
	require.NoError(t, s.AutoMigrate(context.Background()))
	t.Cleanup(s.Close)
	return s, path
}

func TestSQLiteStoreFilePermissions(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX permissions only")
	}
	_, path := newTestSQLite(t)
	info, err := os.Stat(path)
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(0o600), info.Mode().Perm())
	dirInfo, err := os.Stat(filepath.Dir(path))
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(0o700), dirInfo.Mode().Perm())
}

func TestSQLiteStoreLifecycle(t *testing.T) {
	ctx := context.Background()
	s, _ := newTestSQLite(t)

	u, err := s.CreateUser(ctx, "owner@example.com", "hash")
	require.NoError(t, err)
	_, err = s.CreateUser(ctx, "owner@example.com", "hash")
	assert.Error(t, err, "duplicate email must be rejected")
	_, err = s.CreateUser(ctx, "second@example.com", "hash")
	assert.Error(t, err, "single-owner constraint must reject a second user")

	n, err := s.CountUsers(ctx)
	require.NoError(t, err)
	assert.EqualValues(t, 1, n)

	got, err := s.GetUserByEmail(ctx, "owner@example.com")
	require.NoError(t, err)
	assert.Equal(t, u.ID, got.ID)
	require.NoError(t, s.UpdateUserPassword(ctx, u.ID, "hash2"))
	got, err = s.GetUserByID(ctx, u.ID)
	require.NoError(t, err)
	assert.Equal(t, "hash2", got.PasswordHash)
	_, err = s.GetUserByEmail(ctx, "missing@example.com")
	assert.ErrorIs(t, err, ErrNotFound)

	// Sessions, including expiry.
	_, err = s.CreateSession(ctx, "live", u.ID, "127.0.0.1", "ua", time.Now().Add(time.Hour))
	require.NoError(t, err)
	_, err = s.CreateSession(ctx, "expired", u.ID, "127.0.0.1", "ua", time.Now().Add(-time.Minute))
	require.NoError(t, err)
	sess, err := s.GetSessionByID(ctx, "live")
	require.NoError(t, err)
	assert.Equal(t, u.ID, sess.UserID)
	_, err = s.GetSessionByID(ctx, "expired")
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, s.UpdateSessionActivity(ctx, "live"))

	// Credentials are owner-scoped.
	c1, err := s.CreateCredential(ctx, uuid.Nil, u.ID, CredentialTypeWebsite, "first", "ct1", "n1")
	require.NoError(t, err)
	assert.NotEqual(t, uuid.Nil, c1.ID)
	time.Sleep(2 * time.Millisecond)
	c2, err := s.CreateCredential(ctx, uuid.New(), u.ID, CredentialTypeAPI, "second", "ct2", "n2")
	require.NoError(t, err)

	list, err := s.ListCredentialsMetadata(ctx, u.ID)
	require.NoError(t, err)
	require.Len(t, list, 2)
	assert.Equal(t, c2.ID, list[0].ID, "most recently updated first")

	other := uuid.New()
	_, err = s.GetCredentialForDecryption(ctx, c1.ID, other)
	assert.ErrorIs(t, err, ErrNotFound)
	_, err = s.UpdateCredential(ctx, c1.ID, other, CredentialTypeGeneric, "x", "y", "z")
	assert.ErrorIs(t, err, ErrNotFound)
	assert.ErrorIs(t, s.DeleteCredential(ctx, c1.ID, other), ErrNotFound)

	upd, err := s.UpdateCredential(ctx, c1.ID, u.ID, CredentialTypeGeneric, "renamed", "ct3", "n3")
	require.NoError(t, err)
	assert.Equal(t, "renamed", upd.Name)
	assert.Equal(t, "ct3", upd.EncryptedPayload)
	assert.Equal(t, "n3", upd.Nonce)

	// Recovery codes.
	rc, err := s.CreateRecoveryCode(ctx, uuid.Nil, u.ID, "digest")
	require.NoError(t, err)
	active, err := s.ListActiveRecoveryCodes(ctx, u.ID)
	require.NoError(t, err)
	require.Len(t, active, 1)
	require.NoError(t, s.MarkRecoveryCodeUsed(ctx, rc.ID))
	active, err = s.ListActiveRecoveryCodes(ctx, u.ID)
	require.NoError(t, err)
	assert.Empty(t, active)

	// Audit events.
	_, err = s.CreateAuditEvent(ctx, uuid.Nil, &u.ID, &c1.ID, "SECRET_COPIED", "127.0.0.1", "ua", json.RawMessage(`{"field":"password"}`))
	require.NoError(t, err)
	_, err = s.CreateAuditEvent(ctx, uuid.Nil, &u.ID, nil, "LOGIN_SUCCESS", "127.0.0.1", "ua", nil)
	require.NoError(t, err)
	events, err := s.ListAuditEventsByUser(ctx, u.ID, 10, 0)
	require.NoError(t, err)
	require.Len(t, events, 2)
	assert.Equal(t, "LOGIN_SUCCESS", events[0].EventType)
	assert.Nil(t, events[0].CredentialID)
	assert.JSONEq(t, `{"field":"password"}`, string(events[1].Metadata))

	// Deleting a credential keeps its audit trail but clears the reference.
	require.NoError(t, s.DeleteCredential(ctx, c1.ID, u.ID))
	events, err = s.ListAuditEventsByUser(ctx, u.ID, 10, 0)
	require.NoError(t, err)
	assert.Nil(t, events[1].CredentialID)

	// Deleting the user cascades to owned rows.
	require.NoError(t, s.DeleteUser(ctx, u.ID))
	_, err = s.GetSessionByID(ctx, "live")
	assert.ErrorIs(t, err, ErrNotFound)
	list, err = s.ListCredentialsMetadata(ctx, u.ID)
	require.NoError(t, err)
	assert.Empty(t, list)
}

func TestSQLiteStorePersistsAcrossReopen(t *testing.T) {
	ctx := context.Background()
	s, path := newTestSQLite(t)
	u, err := s.CreateUser(ctx, "owner@example.com", "hash")
	require.NoError(t, err)
	s.Close()

	reopened, err := NewSQLiteStore(ctx, path)
	require.NoError(t, err)
	defer reopened.Close()
	require.NoError(t, reopened.AutoMigrate(ctx))
	got, err := reopened.GetUserByID(ctx, u.ID)
	require.NoError(t, err)
	assert.Equal(t, "owner@example.com", got.Email)
}
