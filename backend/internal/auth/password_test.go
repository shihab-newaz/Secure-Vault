package auth

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var testFastParams = &Argon2idParams{
	Memory:      8 * 1024,
	Iterations:  1,
	Parallelism: 2,
	SaltLength:  16,
	KeyLength:   32,
}

func TestPassword_HashAndVerify(t *testing.T) {
	password := "CorrectVaultPassword123#!"

	hash, err := HashPassword(password, testFastParams)
	require.NoError(t, err)
	assert.NotEmpty(t, hash)
	assert.Contains(t, hash, "$argon2id$")

	// Correct password must verify
	valid, err := VerifyPassword(password, hash)
	require.NoError(t, err)
	assert.True(t, valid)

	// Wrong password must fail
	valid, err = VerifyPassword("WrongPassword123", hash)
	assert.ErrorIs(t, err, ErrPasswordMismatch)
	assert.False(t, valid)
}

func TestPassword_EmptyPasswordRejected(t *testing.T) {
	_, err := HashPassword("", testFastParams)
	assert.ErrorIs(t, err, ErrEmptyPassword)

	_, err = VerifyPassword("", "$argon2id$v=19$m=65536,t=3,p=4$abc$def")
	assert.ErrorIs(t, err, ErrEmptyPassword)
}

func TestPassword_MalformedHashRejected(t *testing.T) {
	_, err := VerifyPassword("test", "not_a_valid_hash")
	assert.ErrorIs(t, err, ErrInvalidPasswordHash)

	_, err = VerifyPassword("test", "$argon2id$v=19$bad_format")
	assert.ErrorIs(t, err, ErrInvalidPasswordHash)
}

func TestPassword_DifferentSaltsProduceDifferentHashes(t *testing.T) {
	password := "IdenticalPassword"
	hash1, err := HashPassword(password, testFastParams)
	require.NoError(t, err)

	hash2, err := HashPassword(password, testFastParams)
	require.NoError(t, err)

	assert.NotEqual(t, hash1, hash2, "Two hashes of the same password must have unique salts and hashes")
}
