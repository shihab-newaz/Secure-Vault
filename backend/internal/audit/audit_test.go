package audit

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestAudit_SanitizeMetadata(t *testing.T) {
	dirty := map[string]interface{}{
		"field":          "password",
		"password":       "SuperSecret123!",
		"api_key":        "sk-live-abcdef123456",
		"user_agent":     "Mozilla/5.0",
		"target_name":    "Production DB",
		"nested_context": map[string]interface{}{"database_password": "root"},
	}

	sanitized := SanitizeMetadata(dirty)

	assert.Equal(t, "[REDACTED_SECURITY_POLICY]", sanitized["password"])
	assert.Equal(t, "[REDACTED_SECURITY_POLICY]", sanitized["api_key"])
	assert.Equal(t, "Mozilla/5.0", sanitized["user_agent"])
	assert.Equal(t, "Production DB", sanitized["target_name"])

	nested, ok := sanitized["nested_context"].(map[string]interface{})
	require.True(t, ok)
	assert.Equal(t, "[REDACTED_SECURITY_POLICY]", nested["database_password"])
}

func TestAudit_RecordAndList(t *testing.T) {
	store := database.NewMemoryStore()
	svc := NewService(store)

	ctx := context.Background()
	userID := uuid.New()
	credID := uuid.New()

	meta := map[string]interface{}{
		"action":        "credential_reveal",
		"field_copied":  "password",
		"attempted_key": "some_key_attempt",
	}

	ev, err := svc.Record(ctx, &userID, &credID, EventSecretRevealed, "192.168.1.100", "Mozilla/5.0", meta)
	require.NoError(t, err)
	assert.Equal(t, EventSecretRevealed, ev.EventType)
	assert.Equal(t, &userID, ev.UserID)

	var recordedMeta map[string]interface{}
	err = json.Unmarshal(ev.Metadata, &recordedMeta)
	require.NoError(t, err)
	assert.Equal(t, "[REDACTED_SECURITY_POLICY]", recordedMeta["attempted_key"])

	// List
	list, err := svc.List(ctx, userID, 10, 0)
	require.NoError(t, err)
	assert.Len(t, list, 1)
	assert.Equal(t, ev.ID, list[0].ID)
}
