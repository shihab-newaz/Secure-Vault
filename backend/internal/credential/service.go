package credential

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
	"github.com/securevault/securevault/backend/internal/crypto"
	"github.com/securevault/securevault/backend/internal/database"
)

var (
	ErrUnauthorized = errors.New("unauthorized: incorrect password confirmation")
	ErrMaskedSecret = errors.New("masked placeholder cannot be stored as a secret")
)

type CredentialResponse struct {
	ID        uuid.UUID               `json:"id"`
	UserID    uuid.UUID               `json:"user_id"`
	Type      database.CredentialType `json:"type"`
	Name      string                  `json:"name"`
	CreatedAt time.Time               `json:"created_at"`
	UpdatedAt time.Time               `json:"updated_at"`
}

type CredentialDetailResponse struct {
	ID        uuid.UUID               `json:"id"`
	UserID    uuid.UUID               `json:"user_id"`
	Type      database.CredentialType `json:"type"`
	Name      string                  `json:"name"`
	Payload   map[string]interface{}  `json:"payload"` // Values are masked
	CreatedAt time.Time               `json:"created_at"`
	UpdatedAt time.Time               `json:"updated_at"`
}

type Service struct {
	store  database.Store
	cipher *crypto.CipherEngine
	audit  *audit.Service
}

func NewService(store database.Store, cipher *crypto.CipherEngine, audit *audit.Service) *Service {
	return &Service{
		store:  store,
		cipher: cipher,
		audit:  audit,
	}
}

// Create validates, encrypts the payload with AES-256-GCM, and stores ciphertext + nonce.
func (s *Service) Create(ctx context.Context, userID uuid.UUID, credType database.CredentialType, name string, payload map[string]interface{}, ip, ua string) (*CredentialResponse, error) {
	if err := ValidatePayload(credType, name, payload); err != nil {
		return nil, err
	}

	payloadBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("failed to serialize credential payload: %w", err)
	}

	encrypted, err := s.cipher.Encrypt(payloadBytes)
	if err != nil {
		return nil, fmt.Errorf("encryption error: %w", err)
	}

	credID := uuid.New()
	cred, err := s.store.CreateCredential(ctx, credID, userID, credType, name, encrypted.CiphertextBase64, encrypted.NonceBase64)
	if err != nil {
		return nil, fmt.Errorf("failed to persist credential: %w", err)
	}

	// Audit creation without including secret data
	s.audit.Record(ctx, &userID, &credID, audit.EventCredentialCreated, ip, ua, map[string]interface{}{
		"credential_type": string(credType),
		"credential_name": name,
	})

	return &CredentialResponse{
		ID:        cred.ID,
		UserID:    cred.UserID,
		Type:      cred.Type,
		Name:      cred.Name,
		CreatedAt: cred.CreatedAt,
		UpdatedAt: cred.UpdatedAt,
	}, nil
}

// List returns only metadata. Never decrypts or exposes ciphertext in list queries.
func (s *Service) List(ctx context.Context, userID uuid.UUID) ([]*database.CredentialMetadata, error) {
	return s.store.ListCredentialsMetadata(ctx, userID)
}

// GetMasked retrieves a single credential with sensitive payload values masked by default.
func (s *Service) GetMasked(ctx context.Context, id, userID uuid.UUID) (*CredentialDetailResponse, error) {
	cred, err := s.store.GetCredentialForDecryption(ctx, id, userID)
	if err != nil {
		return nil, err
	}

	decryptedBytes, err := s.cipher.Decrypt(cred.EncryptedPayload, cred.Nonce)
	if err != nil {
		return nil, fmt.Errorf("failed to decrypt credential payload: %w", err)
	}

	var rawPayload map[string]interface{}
	if err := json.Unmarshal(decryptedBytes, &rawPayload); err != nil {
		return nil, fmt.Errorf("failed to parse decrypted payload: %w", err)
	}

	maskedPayload := MaskPayload(cred.Type, rawPayload)

	return &CredentialDetailResponse{
		ID:        cred.ID,
		UserID:    cred.UserID,
		Type:      cred.Type,
		Name:      cred.Name,
		Payload:   maskedPayload,
		CreatedAt: cred.CreatedAt,
		UpdatedAt: cred.UpdatedAt,
	}, nil
}

// Update re-encrypts updated payload with a new distinct nonce.
func (s *Service) Update(ctx context.Context, id, userID uuid.UUID, credType database.CredentialType, name string, payload map[string]interface{}, ip, ua string) (*CredentialResponse, error) {
	// Verify credential exists and belongs to user
	existing, err := s.store.GetCredentialForDecryption(ctx, id, userID)
	if err != nil {
		return nil, err
	}
	if existing.Type != credType {
		return nil, ErrInvalidCredentialType
	}

	decrypted, err := s.cipher.Decrypt(existing.EncryptedPayload, existing.Nonce)
	if err != nil {
		return nil, fmt.Errorf("failed to decrypt existing payload: %w", err)
	}
	merged := make(map[string]interface{})
	if err := json.Unmarshal(decrypted, &merged); err != nil {
		return nil, fmt.Errorf("failed to parse existing payload: %w", err)
	}
	for field, value := range payload {
		if !IsAllowedField(credType, field) {
			return nil, fmt.Errorf("field %q is not allowed", field)
		}
		if IsSensitiveField(credType, field) {
			if text, ok := value.(string); ok && (strings.Contains(text, "••••") || strings.Contains(text, "â€¢")) {
				return nil, ErrMaskedSecret
			}
		}
		merged[field] = value
	}
	if err := ValidatePayload(credType, name, merged); err != nil {
		return nil, err
	}

	payloadBytes, err := json.Marshal(merged)
	if err != nil {
		return nil, fmt.Errorf("failed to serialize payload: %w", err)
	}

	// Fresh encryption generates a new random nonce
	encrypted, err := s.cipher.Encrypt(payloadBytes)
	if err != nil {
		return nil, fmt.Errorf("encryption error: %w", err)
	}

	updated, err := s.store.UpdateCredential(ctx, id, userID, credType, name, encrypted.CiphertextBase64, encrypted.NonceBase64)
	if err != nil {
		return nil, fmt.Errorf("update error: %w", err)
	}

	s.audit.Record(ctx, &userID, &id, audit.EventCredentialUpdated, ip, ua, map[string]interface{}{
		"credential_type": string(credType),
		"credential_name": name,
		"previous_name":   existing.Name,
	})

	return &CredentialResponse{
		ID:        updated.ID,
		UserID:    updated.UserID,
		Type:      updated.Type,
		Name:      updated.Name,
		CreatedAt: updated.CreatedAt,
		UpdatedAt: updated.UpdatedAt,
	}, nil
}

// Delete permanently removes a credential.
func (s *Service) Delete(ctx context.Context, id, userID uuid.UUID, ip, ua string) error {
	existing, err := s.store.GetCredentialForDecryption(ctx, id, userID)
	if err != nil {
		return err
	}

	if err := s.store.DeleteCredential(ctx, id, userID); err != nil {
		return err
	}

	s.audit.Record(ctx, &userID, &id, audit.EventCredentialDeleted, ip, ua, map[string]interface{}{
		"credential_type": string(existing.Type),
		"credential_name": existing.Name,
	})

	return nil
}

// CopyField decrypts and returns requested field for immediate clipboard transfer.
// Records SECRET_COPIED audit event without logging the secret value.
func (s *Service) CopyField(ctx context.Context, id, userID uuid.UUID, fieldName, password string, ip, ua string) (string, error) {
	cred, err := s.store.GetCredentialForDecryption(ctx, id, userID)
	if err != nil {
		return "", err
	}
	if !IsAllowedField(cred.Type, fieldName) {
		return "", ErrFieldNotFound
	}
	user, err := s.store.GetUserByID(ctx, userID)
	if err != nil {
		return "", err
	}
	valid, err := auth.VerifyPassword(password, user.PasswordHash)
	if err != nil || !valid {
		_, _ = s.audit.Record(ctx, &userID, &id, audit.EventSecretCopyFailed, ip, ua, map[string]interface{}{
			"reason": "invalid_password", "target_field": fieldName,
		})
		return "", ErrUnauthorized
	}

	decryptedBytes, err := s.cipher.Decrypt(cred.EncryptedPayload, cred.Nonce)
	if err != nil {
		return "", fmt.Errorf("decryption error: %w", err)
	}

	var rawPayload map[string]interface{}
	if err := json.Unmarshal(decryptedBytes, &rawPayload); err != nil {
		return "", fmt.Errorf("failed to parse payload: %w", err)
	}

	fieldVal, ok := rawPayload[fieldName]
	if !ok || !IsAllowedField(cred.Type, fieldName) {
		return "", ErrFieldNotFound
	}

	valStr := fmt.Sprintf("%v", fieldVal)

	// Audit secret copy event (WITHOUT the value)
	if _, err := s.audit.Record(ctx, &userID, &id, audit.EventSecretCopied, ip, ua, map[string]interface{}{
		"credential_name": cred.Name,
		"credential_type": string(cred.Type),
		"field_copied":    fieldName,
	}); err != nil {
		return "", fmt.Errorf("failed to record disclosure audit event: %w", err)
	}

	return valStr, nil
}

// RevealField requires re-verifying user's password with Argon2id before decrypting and disclosing the secret.
func (s *Service) RevealField(ctx context.Context, id, userID uuid.UUID, fieldName, password string, ip, ua string) (string, error) {
	cred, err := s.store.GetCredentialForDecryption(ctx, id, userID)
	if err != nil {
		return "", err
	}
	if !IsAllowedField(cred.Type, fieldName) {
		return "", ErrFieldNotFound
	}
	user, err := s.store.GetUserByID(ctx, userID)
	if err != nil {
		return "", err
	}

	valid, err := auth.VerifyPassword(password, user.PasswordHash)
	if err != nil || !valid {
		// Log failed reveal attempt
		s.audit.Record(ctx, &userID, &id, audit.EventSecretRevealFailed, ip, ua, map[string]interface{}{
			"reason":       "invalid_password",
			"target_field": fieldName,
		})
		return "", ErrUnauthorized
	}

	decryptedBytes, err := s.cipher.Decrypt(cred.EncryptedPayload, cred.Nonce)
	if err != nil {
		return "", fmt.Errorf("decryption error: %w", err)
	}

	var rawPayload map[string]interface{}
	if err := json.Unmarshal(decryptedBytes, &rawPayload); err != nil {
		return "", fmt.Errorf("failed to parse payload: %w", err)
	}

	fieldVal, ok := rawPayload[fieldName]
	if !ok || !IsAllowedField(cred.Type, fieldName) {
		return "", ErrFieldNotFound
	}

	valStr := fmt.Sprintf("%v", fieldVal)

	// Audit successful reveal event (WITHOUT secret value)
	if _, err := s.audit.Record(ctx, &userID, &id, audit.EventSecretRevealed, ip, ua, map[string]interface{}{
		"credential_name": cred.Name,
		"credential_type": string(cred.Type),
		"field_revealed":  fieldName,
	}); err != nil {
		return "", fmt.Errorf("failed to record disclosure audit event: %w", err)
	}

	return valStr, nil
}
