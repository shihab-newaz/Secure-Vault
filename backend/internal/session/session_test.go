package session

import (
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSession_GenerateTokens(t *testing.T) {
	pair1, err := GenerateSessionToken()
	require.NoError(t, err)
	assert.Len(t, pair1.PlaintextToken, 64) // 32 bytes hex encoded
	assert.Len(t, pair1.TokenHash, 64)      // SHA256 hex encoded

	pair2, err := GenerateSessionToken()
	require.NoError(t, err)
	assert.NotEqual(t, pair1.PlaintextToken, pair2.PlaintextToken)
	assert.NotEqual(t, pair1.TokenHash, pair2.TokenHash)
}

func TestSession_HashTokenDeterministic(t *testing.T) {
	token := "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789"
	hash1 := HashToken(token)
	hash2 := HashToken(token)
	assert.Equal(t, hash1, hash2)
}

func TestSession_CookieApplication(t *testing.T) {
	rec := httptest.NewRecorder()
	cfg := DefaultCookieConfig(true)

	SetSessionCookie(rec, "sample_token", cfg)
	res := rec.Result()
	cookies := res.Cookies()

	require.Len(t, cookies, 1)
	cookie := cookies[0]
	assert.Equal(t, DefaultCookieName, cookie.Name)
	assert.Equal(t, "sample_token", cookie.Value)
	assert.True(t, cookie.HttpOnly, "Session cookie must be HttpOnly to mitigate XSS theft")
	assert.True(t, cookie.Secure, "Session cookie must be Secure in production")
	assert.True(t, cookie.MaxAge > 0)

	// Test Clearing Cookie
	rec2 := httptest.NewRecorder()
	ClearSessionCookie(rec2, cfg)
	res2 := rec2.Result()
	clearedCookies := res2.Cookies()
	require.Len(t, clearedCookies, 1)
	assert.Equal(t, -1, clearedCookies[0].MaxAge)
	assert.Empty(t, clearedCookies[0].Value)
}
