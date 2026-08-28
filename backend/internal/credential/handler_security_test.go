package credential

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/middleware"
	"github.com/securevault/securevault/backend/internal/session"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCopyEndpointRequiresSessionAndPasswordReauthentication(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := context.Background()
	service, store, _, userID, password := setupTestService(t)
	created, err := service.Create(ctx, userID, database.CredentialTypeGeneric, "Production token", map[string]interface{}{
		"username": "deploy", "secret": "token-value-must-stay-private",
	}, "127.0.0.1", "test")
	require.NoError(t, err)

	handler := NewHandler(service)
	router := gin.New()
	group := router.Group("/api/credentials", middleware.RequireAuth(store))
	group.POST("/:id/copy", handler.Copy)

	request := func(body map[string]string, cookie *http.Cookie) *httptest.ResponseRecorder {
		encoded, marshalErr := json.Marshal(body)
		require.NoError(t, marshalErr)
		req := httptest.NewRequest(http.MethodPost, "/api/credentials/"+created.ID.String()+"/copy", bytes.NewReader(encoded))
		req.Header.Set("Content-Type", "application/json")
		if cookie != nil {
			req.AddCookie(cookie)
		}
		response := httptest.NewRecorder()
		router.ServeHTTP(response, req)
		return response
	}

	assert.Equal(t, http.StatusUnauthorized, request(map[string]string{"field": "secret", "password": password}, nil).Code)

	token, err := session.GenerateSessionToken()
	require.NoError(t, err)
	_, err = store.CreateSession(ctx, token.TokenHash, userID, "127.0.0.1", "test", time.Now().Add(time.Hour))
	require.NoError(t, err)
	cookie := &http.Cookie{Name: session.DefaultCookieName, Value: token.PlaintextToken}

	wrong := request(map[string]string{"field": "secret", "password": "wrong-password"}, cookie)
	assert.Equal(t, http.StatusUnauthorized, wrong.Code)
	assert.NotContains(t, wrong.Body.String(), "token-value-must-stay-private")

	missingPassword := request(map[string]string{"field": "secret"}, cookie)
	assert.Equal(t, http.StatusBadRequest, missingPassword.Code)

	correct := request(map[string]string{"field": "secret", "password": password}, cookie)
	assert.Equal(t, http.StatusOK, correct.Code)
	assert.Contains(t, correct.Body.String(), "token-value-must-stay-private")
}
