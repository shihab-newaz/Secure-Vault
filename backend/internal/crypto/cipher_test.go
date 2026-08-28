package crypto

import (
	"crypto/rand"
	"encoding/base64"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func generateTestKey(t *testing.T) []byte {
	key := make([]byte, 32)
	_, err := rand.Read(key)
	require.NoError(t, err)
	return key
}

func TestCipherEngine_KeyValidation(t *testing.T) {
	t.Run("rejects short key", func(t *testing.T) {
		shortKey := make([]byte, 16)
		_, err := NewCipherEngine(shortKey)
		assert.ErrorIs(t, err, ErrInvalidKeyLength)
	})

	t.Run("rejects long key", func(t *testing.T) {
		longKey := make([]byte, 64)
		_, err := NewCipherEngine(longKey)
		assert.ErrorIs(t, err, ErrInvalidKeyLength)
	})

	t.Run("accepts exact 32-byte key", func(t *testing.T) {
		key := generateTestKey(t)
		engine, err := NewCipherEngine(key)
		assert.NoError(t, err)
		assert.NotNil(t, engine)
	})

	t.Run("creates from valid base64 key", func(t *testing.T) {
		key := generateTestKey(t)
		encoded := base64.StdEncoding.EncodeToString(key)
		engine, err := NewCipherEngineFromBase64(encoded)
		assert.NoError(t, err)
		assert.NotNil(t, engine)
	})
}

func TestCipherEngine_EncryptDecryptRoundtrip(t *testing.T) {
	key := generateTestKey(t)
	engine, err := NewCipherEngine(key)
	require.NoError(t, err)

	originalData := []byte(`{"username":"admin","password":"super_secure_vault_password_123!"}`)

	encrypted, err := engine.Encrypt(originalData)
	require.NoError(t, err)
	assert.NotEmpty(t, encrypted.CiphertextBase64)
	assert.NotEmpty(t, encrypted.NonceBase64)

	// Decrypt
	decrypted, err := engine.Decrypt(encrypted.CiphertextBase64, encrypted.NonceBase64)
	require.NoError(t, err)
	assert.Equal(t, originalData, decrypted)
}

func TestCipherEngine_NonceUniqueness(t *testing.T) {
	key := generateTestKey(t)
	engine, err := NewCipherEngine(key)
	require.NoError(t, err)

	data := []byte("constant_secret_data")
	nonces := make(map[string]bool)

	// Encrypt 100 times, ensuring no two nonces are identical
	for i := 0; i < 100; i++ {
		enc, err := engine.Encrypt(data)
		require.NoError(t, err)
		assert.False(t, nonces[enc.NonceBase64], "Nonce was reused! Critical GCM invariant violated.")
		nonces[enc.NonceBase64] = true
	}
}

func TestCipherEngine_TamperedCiphertextFails(t *testing.T) {
	key := generateTestKey(t)
	engine, err := NewCipherEngine(key)
	require.NoError(t, err)

	originalData := []byte("confidential_database_credentials")
	encrypted, err := engine.Encrypt(originalData)
	require.NoError(t, err)

	rawCiphertext, err := base64.StdEncoding.DecodeString(encrypted.CiphertextBase64)
	require.NoError(t, err)

	// Tamper with one bit
	rawCiphertext[0] ^= 0xFF
	tamperedBase64 := base64.StdEncoding.EncodeToString(rawCiphertext)

	_, err = engine.Decrypt(tamperedBase64, encrypted.NonceBase64)
	assert.ErrorIs(t, err, ErrAuthenticationFailed, "Tampered ciphertext must fail GCM authentication check")
}

func TestCipherEngine_DifferentKeyFails(t *testing.T) {
	key1 := generateTestKey(t)
	key2 := generateTestKey(t)

	engine1, err := NewCipherEngine(key1)
	require.NoError(t, err)

	engine2, err := NewCipherEngine(key2)
	require.NoError(t, err)

	encrypted, err := engine1.Encrypt([]byte("my_api_key_secret"))
	require.NoError(t, err)

	// Decrypting with wrong key must fail
	_, err = engine2.Decrypt(encrypted.CiphertextBase64, encrypted.NonceBase64)
	assert.ErrorIs(t, err, ErrAuthenticationFailed)
}

func TestCipherEngine_InvalidNonceFails(t *testing.T) {
	key := generateTestKey(t)
	engine, err := NewCipherEngine(key)
	require.NoError(t, err)

	encrypted, err := engine.Encrypt([]byte("test_secret"))
	require.NoError(t, err)

	// 8-byte nonce instead of 12
	invalidNonce := base64.StdEncoding.EncodeToString([]byte("12345678"))
	_, err = engine.Decrypt(encrypted.CiphertextBase64, invalidNonce)
	assert.ErrorIs(t, err, ErrInvalidNonceLength)
}

func TestCipherEngine_EmptyPlaintextRejected(t *testing.T) {
	key := generateTestKey(t)
	engine, err := NewCipherEngine(key)
	require.NoError(t, err)

	_, err = engine.Encrypt([]byte{})
	assert.ErrorIs(t, err, ErrEmptyPlaintext)
}
