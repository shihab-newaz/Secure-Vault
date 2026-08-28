package crypto

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
)

var (
	ErrInvalidKeyLength      = errors.New("encryption key must be exactly 32 bytes (AES-256)")
	ErrCiphertextTooShort    = errors.New("ciphertext is too short or invalid")
	ErrAuthenticationFailed  = errors.New("cipher: message authentication failed (data may be tampered or key is incorrect)")
	ErrInvalidNonceLength    = errors.New("nonce must be 12 bytes for AES-GCM")
	ErrEmptyPlaintext        = errors.New("plaintext cannot be empty")
)

// CipherEngine provides high-assurance AES-256-GCM encryption and decryption.
type CipherEngine struct {
	key []byte
}

// EncryptedData holds the ciphertext (with GCM authentication tag appended) and unique nonce.
type EncryptedData struct {
	CiphertextBase64 string `json:"ciphertext"`
	NonceBase64      string `json:"nonce"`
}

// NewCipherEngine initializes an AES-256-GCM cipher engine with strict key length validation.
func NewCipherEngine(key []byte) (*CipherEngine, error) {
	if len(key) != 32 {
		return nil, fmt.Errorf("%w: received %d bytes", ErrInvalidKeyLength, len(key))
	}
	// Copy key to prevent external mutations
	keyCopy := make([]byte, 32)
	copy(keyCopy, key)
	return &CipherEngine{key: keyCopy}, nil
}

// NewCipherEngineFromBase64 decodes a base64-encoded 32-byte key.
func NewCipherEngineFromBase64(encodedKey string) (*CipherEngine, error) {
	key, err := base64.StdEncoding.DecodeString(encodedKey)
	if err != nil {
		return nil, fmt.Errorf("failed to decode base64 encryption key: %w", err)
	}
	return NewCipherEngine(key)
}

// Encrypt encrypts plaintext using AES-256-GCM with a newly generated, cryptographically secure 12-byte nonce.
// Never reuses a nonce with the same key.
func (c *CipherEngine) Encrypt(plaintext []byte) (*EncryptedData, error) {
	if len(plaintext) == 0 {
		return nil, ErrEmptyPlaintext
	}

	block, err := aes.NewCipher(c.key)
	if err != nil {
		return nil, fmt.Errorf("failed to initialize AES block: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("failed to initialize GCM: %w", err)
	}

	// GCM standard nonce size is 12 bytes
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return nil, fmt.Errorf("failed to generate random nonce: %w", err)
	}

	// Seal encrypts and appends the 16-byte authentication tag
	ciphertext := gcm.Seal(nil, nonce, plaintext, nil)

	return &EncryptedData{
		CiphertextBase64: base64.StdEncoding.EncodeToString(ciphertext),
		NonceBase64:      base64.StdEncoding.EncodeToString(nonce),
	}, nil
}

// Decrypt authenticates and decrypts the base64-encoded ciphertext and nonce.
// Returns ErrAuthenticationFailed if data is tampered, truncated, or incorrect key is used.
func (c *CipherEngine) Decrypt(ciphertextBase64, nonceBase64 string) ([]byte, error) {
	ciphertext, err := base64.StdEncoding.DecodeString(ciphertextBase64)
	if err != nil {
		return nil, fmt.Errorf("invalid base64 ciphertext: %w", err)
	}

	nonce, err := base64.StdEncoding.DecodeString(nonceBase64)
	if err != nil {
		return nil, fmt.Errorf("invalid base64 nonce: %w", err)
	}

	block, err := aes.NewCipher(c.key)
	if err != nil {
		return nil, fmt.Errorf("failed to initialize AES block: %w", err)
	}

	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("failed to initialize GCM: %w", err)
	}

	if len(nonce) != gcm.NonceSize() {
		return nil, ErrInvalidNonceLength
	}

	if len(ciphertext) < gcm.Overhead() {
		return nil, ErrCiphertextTooShort
	}

	plaintext, err := gcm.Open(nil, nonce, ciphertext, nil)
	if err != nil {
		// Do not expose raw internal crypto errors; treat as authentication failure
		return nil, ErrAuthenticationFailed
	}

	return plaintext, nil
}
