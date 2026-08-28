package middleware

import (
	"errors"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/session"
)

const (
	ContextUserIDKey    = "sv_user_id"
	ContextSessionIDKey = "sv_session_id"
)

// GetUserID retrieves the authenticated user's UUID from the Gin context.
func GetUserID(c *gin.Context) (uuid.UUID, error) {
	val, exists := c.Get(ContextUserIDKey)
	if !exists {
		return uuid.Nil, errors.New("user ID not found in context")
	}
	id, ok := val.(uuid.UUID)
	if !ok {
		return uuid.Nil, errors.New("invalid user ID type in context")
	}
	return id, nil
}

// RequireAuth inspects incoming requests for a valid HttpOnly session cookie or Bearer token.
func RequireAuth(store database.Store) gin.HandlerFunc {
	return func(c *gin.Context) {
		var token string

		// 1. Check HttpOnly cookie
		cookieToken, err := c.Cookie(session.DefaultCookieName)
		if err == nil && cookieToken != "" {
			token = cookieToken
		}

		// 2. Fallback to Authorization: Bearer <token> for automated API access
		if token == "" {
			authHeader := c.GetHeader("Authorization")
			if strings.HasPrefix(authHeader, "Bearer ") {
				token = strings.TrimPrefix(authHeader, "Bearer ")
			}
		}

		if token == "" {
			RespondUnauthorized(c, "Missing authentication credentials")
			return
		}

		// Compute SHA-256 hash of token to match stored session hash
		tokenHash := session.HashToken(token)

		sess, err := store.GetSessionByID(c.Request.Context(), tokenHash)
		if err != nil || time.Now().UTC().After(sess.ExpiresAt) {
			RespondUnauthorized(c, "Invalid or expired session. Please log in again.")
			return
		}

		// Best-effort activity refresh using the live request context. A goroutine
		// would inherit a context that is cancelled as soon as the request ends.
		_ = store.UpdateSessionActivity(c.Request.Context(), sess.ID)

		// Set authenticated user context
		c.Set(ContextUserIDKey, sess.UserID)
		c.Set(ContextSessionIDKey, sess.ID)

		c.Next()
	}
}
