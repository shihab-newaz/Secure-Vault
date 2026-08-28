package audit

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/database"
)

// Supported canonical audit events
const (
	EventLoginSuccess       = "LOGIN_SUCCESS"
	EventLoginFailed        = "LOGIN_FAILED"
	EventLogout             = "LOGOUT"
	EventCredentialCreated  = "CREDENTIAL_CREATED"
	EventCredentialUpdated  = "CREDENTIAL_UPDATED"
	EventCredentialDeleted  = "CREDENTIAL_DELETED"
	EventSecretCopied       = "SECRET_COPIED"
	EventSecretCopyFailed   = "SECRET_COPY_FAILED"
	EventSecretRevealed     = "SECRET_REVEALED"
	EventSecretRevealFailed = "SECRET_REVEAL_FAILED"
	EventPasswordChanged    = "PASSWORD_CHANGED"
	EventRecoveryCodeUsed   = "RECOVERY_CODE_USED"
	EventAccountExported    = "ACCOUNT_EXPORTED"
	EventAccountDeleted     = "ACCOUNT_DELETED"
)

// ProhibitedKeys lists substrings that must never appear as metadata keys or values in audit events.
var ProhibitedKeys = []string{
	"password",
	"secret",
	"api_key",
	"token",
	"license_key",
	"cipher",
	"nonce",
	"recovery_code",
	"hash",
	"key",
}

// Service records security events after applying defense-in-depth metadata redaction.
// Callers must use typed, non-secret metadata and must never pass credential values.
type Service struct {
	store database.Store
}

func NewService(store database.Store) *Service {
	return &Service{store: store}
}

// SanitizeMetadata recursively redacts prohibited keys and obvious token-like values.
func SanitizeMetadata(meta map[string]interface{}) map[string]interface{} {
	if meta == nil {
		return map[string]interface{}{}
	}

	sanitized := make(map[string]interface{})
	for k, v := range meta {
		lowerKey := strings.ToLower(k)
		isProhibited := false
		for _, prohibited := range ProhibitedKeys {
			if strings.Contains(lowerKey, prohibited) {
				isProhibited = true
				break
			}
		}

		if isProhibited {
			// Redact immediately
			sanitized[k] = "[REDACTED_SECURITY_POLICY]"
			continue
		}

		switch typedVal := v.(type) {
		case map[string]interface{}:
			sanitized[k] = SanitizeMetadata(typedVal)
		case string:
			// Check if value itself looks like a raw JWT or base64 key
			if len(typedVal) > 64 && (strings.HasPrefix(typedVal, "ey") || strings.HasSuffix(typedVal, "=")) {
				sanitized[k] = "[REDACTED_HIGH_ENTROPY_STRING]"
			} else {
				sanitized[k] = typedVal
			}
		default:
			sanitized[k] = v
		}
	}
	return sanitized
}

// Record logs an audit event with sanitized metadata.
func (s *Service) Record(ctx context.Context, userID, credID *uuid.UUID, eventType, ip, ua string, metadata map[string]interface{}) (*database.AuditEvent, error) {
	safeMeta := SanitizeMetadata(metadata)
	bytes, err := json.Marshal(safeMeta)
	if err != nil {
		bytes = []byte(`{}`)
	}

	return s.store.CreateAuditEvent(ctx, uuid.New(), userID, credID, eventType, ip, ua, bytes)
}

// List retrieves paginated audit events for a user.
func (s *Service) List(ctx context.Context, userID uuid.UUID, limit, offset int) ([]*database.AuditEvent, error) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	return s.store.ListAuditEventsByUser(ctx, userID, limit, offset)
}
