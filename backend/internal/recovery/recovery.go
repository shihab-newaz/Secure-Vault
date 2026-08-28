package recovery

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
	"github.com/securevault/securevault/backend/internal/database"
)

var (
	ErrInvalidRecoveryCode = errors.New("invalid or already consumed recovery code")
	ErrUserNotFound        = errors.New("user not found")
)

const (
	RecoveryCodeCharset = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ" // Crockford Base32-like without ambiguous 0/O/1/I
	NumRecoveryCodes    = 8
)

type GeneratedCode struct {
	Plaintext string `json:"code"`
	Hash      string `json:"-"`
}

type Service struct {
	store database.Store
	audit *audit.Service
}

func NewService(store database.Store, audit *audit.Service) *Service {
	return &Service{
		store: store,
		audit: audit,
	}
}

// GenerateCodeString creates a single formatted recovery code (e.g., K9F3-XP21-JD82).
func GenerateCodeString() (string, error) {
	var sb strings.Builder
	charsetSize := big.NewInt(int64(len(RecoveryCodeCharset)))
	for i := 0; i < 12; i++ {
		if i > 0 && i%4 == 0 {
			sb.WriteRune('-')
		}
		index, err := rand.Int(rand.Reader, charsetSize)
		if err != nil {
			return "", fmt.Errorf("failed to generate recovery code: %w", err)
		}
		sb.WriteByte(RecoveryCodeCharset[index.Int64()])
	}
	return sb.String(), nil
}

// HashRecoveryCode hashes a recovery code using SHA-256 with normalization.
func HashRecoveryCode(code string) string {
	cleaned := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(code), "-", ""))
	sum := sha256.Sum256([]byte(cleaned))
	return hex.EncodeToString(sum[:])
}

// GenerateBatch creates 8 fresh recovery codes for a user, hashes them, and persists them.
func (s *Service) GenerateBatch(ctx context.Context, userID uuid.UUID) ([]string, error) {
	// Invalidate previous recovery codes
	if err := s.store.DeleteUserRecoveryCodes(ctx, userID); err != nil {
		return nil, err
	}

	plaintextCodes := make([]string, 0, NumRecoveryCodes)

	for i := 0; i < NumRecoveryCodes; i++ {
		code, err := GenerateCodeString()
		if err != nil {
			return nil, err
		}
		hash := HashRecoveryCode(code)
		_, err = s.store.CreateRecoveryCode(ctx, uuid.New(), userID, hash)
		if err != nil {
			return nil, fmt.Errorf("failed to save recovery code: %w", err)
		}
		plaintextCodes = append(plaintextCodes, code)
	}

	return plaintextCodes, nil
}

// RecoverAccount verifies the code, updates user password, marks code used, and purges all sessions.
func (s *Service) RecoverAccount(ctx context.Context, email, recoveryCode, newPassword, ip, ua string) error {
	user, err := s.store.GetUserByEmail(ctx, email)
	if err != nil {
		return ErrUserNotFound
	}

	activeCodes, err := s.store.ListActiveRecoveryCodes(ctx, user.ID)
	if err != nil {
		return err
	}

	providedHash := HashRecoveryCode(recoveryCode)
	var matchedCode *database.RecoveryCode

	for _, rc := range activeCodes {
		if rc.CodeHash == providedHash {
			matchedCode = rc
			break
		}
	}

	if matchedCode == nil {
		return ErrInvalidRecoveryCode
	}

	// Consume code
	if err := s.store.MarkRecoveryCodeUsed(ctx, matchedCode.ID); err != nil {
		return fmt.Errorf("failed to mark recovery code used: %w", err)
	}

	// Hash new password with Argon2id
	newHash, err := auth.HashPassword(newPassword, auth.DefaultParams)
	if err != nil {
		return fmt.Errorf("password hashing failed: %w", err)
	}

	if err := s.store.UpdateUserPassword(ctx, user.ID, newHash); err != nil {
		return fmt.Errorf("failed to update password: %w", err)
	}

	// Invalidate all existing sessions (session revocation on password reset)
	if err := s.store.DeleteUserSessions(ctx, user.ID); err != nil {
		return fmt.Errorf("failed to invalidate sessions: %w", err)
	}

	// Audit recovery
	s.audit.Record(ctx, &user.ID, nil, audit.EventRecoveryCodeUsed, ip, ua, map[string]interface{}{
		"recovery_code_id": matchedCode.ID.String(),
	})

	return nil
}
