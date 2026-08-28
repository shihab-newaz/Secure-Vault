package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"golang.org/x/crypto/argon2"
)

var (
	ErrInvalidPasswordHash = errors.New("encoded password hash has invalid format")
	ErrIncompatibleVersion = errors.New("incompatible argon2 version")
	ErrPasswordMismatch    = errors.New("incorrect password")
	ErrEmptyPassword       = errors.New("password cannot be empty")
)

// Argon2idParams holds OWASP ASVS aligned tuning parameters.
type Argon2idParams struct {
	Memory      uint32 // 64 MB
	Iterations  uint32 // 3 passes
	Parallelism uint8  // 4 threads
	SaltLength  uint32 // 16 bytes
	KeyLength   uint32 // 32 bytes
}

// DefaultParams provides OWASP ASVS recommended baseline for interactive logins.
var DefaultParams = &Argon2idParams{
	Memory:      64 * 1024, // 64 MB
	Iterations:  3,
	Parallelism: 4,
	SaltLength:  16,
	KeyLength:   32,
}

// HashPassword hashes a plaintext password using Argon2id with random salt.
func HashPassword(password string, params *Argon2idParams) (string, error) {
	if len(password) == 0 {
		return "", ErrEmptyPassword
	}
	if params == nil {
		params = DefaultParams
	}

	salt := make([]byte, params.SaltLength)
	if _, err := io.ReadFull(rand.Reader, salt); err != nil {
		return "", fmt.Errorf("failed to generate random salt: %w", err)
	}

	hash := argon2.IDKey([]byte(password), salt, params.Iterations, params.Memory, params.Parallelism, params.KeyLength)

	// Format as PHC string: $argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>
	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Hash := base64.RawStdEncoding.EncodeToString(hash)

	encoded := fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, params.Memory, params.Iterations, params.Parallelism, b64Salt, b64Hash,
	)
	return encoded, nil
}

// VerifyPassword checks whether a plaintext password matches the encoded Argon2id hash.
// Uses subtle.ConstantTimeCompare to mitigate timing attacks.
func VerifyPassword(password, encodedHash string) (bool, error) {
	if len(password) == 0 {
		return false, ErrEmptyPassword
	}

	parts := strings.Split(encodedHash, "$")
	if len(parts) != 6 {
		return false, ErrInvalidPasswordHash
	}

	if parts[1] != "argon2id" {
		return false, errors.New("unsupported hash algorithm")
	}

	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil {
		return false, ErrInvalidPasswordHash
	}
	if version != argon2.Version {
		return false, ErrIncompatibleVersion
	}

	params := &Argon2idParams{}
	for _, param := range strings.Split(parts[3], ",") {
		kv := strings.Split(param, "=")
		if len(kv) != 2 {
			return false, ErrInvalidPasswordHash
		}
		val, err := strconv.ParseUint(kv[1], 10, 32)
		if err != nil {
			return false, ErrInvalidPasswordHash
		}
		switch kv[0] {
		case "m":
			params.Memory = uint32(val)
		case "t":
			params.Iterations = uint32(val)
		case "p":
			params.Parallelism = uint8(val)
		}
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, fmt.Errorf("invalid salt encoding: %w", err)
	}

	expectedHash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false, fmt.Errorf("invalid hash encoding: %w", err)
	}
	params.KeyLength = uint32(len(expectedHash))
	if params.Memory < 8*1024 || params.Memory > 1024*1024 ||
		params.Iterations < 1 || params.Iterations > 10 ||
		params.Parallelism < 1 || params.Parallelism > 16 ||
		len(salt) < 8 || len(salt) > 64 ||
		params.KeyLength < 16 || params.KeyLength > 64 {
		return false, ErrInvalidPasswordHash
	}

	computedHash := argon2.IDKey([]byte(password), salt, params.Iterations, params.Memory, params.Parallelism, params.KeyLength)

	if subtle.ConstantTimeCompare(expectedHash, computedHash) != 1 {
		return false, ErrPasswordMismatch
	}

	return true, nil
}
