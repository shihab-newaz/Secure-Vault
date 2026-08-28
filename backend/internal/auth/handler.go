package auth

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/middleware"
	"github.com/securevault/securevault/backend/internal/session"
)

// RecoveryGenerator decouples auth handler from concrete recovery package to prevent import cycles.
type RecoveryGenerator interface {
	GenerateBatch(ctx context.Context, userID uuid.UUID) ([]string, error)
}

type Handler struct {
	store        database.Store
	audit        *audit.Service
	recovery     RecoveryGenerator
	cookieConfig session.CookieConfig
}

func NewHandler(store database.Store, audit *audit.Service, recovery RecoveryGenerator, cookieCfg session.CookieConfig) *Handler {
	return &Handler{
		store:        store,
		audit:        audit,
		recovery:     recovery,
		cookieConfig: cookieCfg,
	}
}

type SetupRequest struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required,min=10"`
}

type SetupResponse struct {
	User          *database.User `json:"user"`
	RecoveryCodes []string       `json:"recovery_codes"`
}

// Setup creates the initial vault owner and generates 8 recovery codes.
func (h *Handler) Setup(c *gin.Context) {
	count, err := h.store.CountUsers(c.Request.Context())
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}
	if count > 0 {
		middleware.RespondBadRequest(c, "VAULT_ALREADY_INITIALIZED", "Initial setup has already been completed.")
		return
	}

	var req SetupRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	normalizedEmail := strings.ToLower(strings.TrimSpace(req.Email))
	passwordHash, err := HashPassword(req.Password, DefaultParams)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	user, err := h.store.CreateUser(c.Request.Context(), normalizedEmail, passwordHash)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	// Generate 8 one-time recovery codes
	codes, err := h.recovery.GenerateBatch(c.Request.Context(), user.ID)
	if err != nil {
		_ = h.store.DeleteUser(c.Request.Context(), user.ID)
		middleware.RespondInternalError(c)
		return
	}

	// Generate authenticated session
	tokenPair, err := session.GenerateSessionToken()
	if err != nil {
		_ = h.store.DeleteUser(c.Request.Context(), user.ID)
		middleware.RespondInternalError(c)
		return
	}
	expiresAt := time.Now().UTC().Add(session.DefaultSessionTTL)
	if _, err = h.store.CreateSession(c.Request.Context(), tokenPair.TokenHash, user.ID, c.ClientIP(), c.Request.UserAgent(), expiresAt); err != nil {
		_ = h.store.DeleteUser(c.Request.Context(), user.ID)
		middleware.RespondInternalError(c)
		return
	}
	session.SetSessionCookie(c.Writer, tokenPair.PlaintextToken, h.cookieConfig)

	h.audit.Record(c.Request.Context(), &user.ID, nil, audit.EventLoginSuccess, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
		"action": "vault_initial_setup",
	})

	c.JSON(http.StatusCreated, SetupResponse{
		User:          user,
		RecoveryCodes: codes,
	})
}

// Status checks whether the vault has been initialized.
func (h *Handler) Status(c *gin.Context) {
	count, err := h.store.CountUsers(c.Request.Context())
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"initialized": count > 0,
	})
}

type LoginRequest struct {
	Email    string `json:"email" binding:"required,email"`
	Password string `json:"password" binding:"required"`
}

// Login authenticates user and creates a secure HttpOnly session cookie.
func (h *Handler) Login(c *gin.Context) {
	var req LoginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_CREDENTIALS", "Invalid email or password format")
		return
	}

	normalizedEmail := strings.ToLower(strings.TrimSpace(req.Email))
	user, err := h.store.GetUserByEmail(c.Request.Context(), normalizedEmail)
	if err != nil {
		// Constant-time mitigation: perform dummy verification
		_, _ = HashPassword("dummy_password_constant_time", DefaultParams)
		h.audit.Record(c.Request.Context(), nil, nil, audit.EventLoginFailed, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
			"email_attempt": normalizedEmail,
		})
		middleware.RespondUnauthorized(c, "Invalid email or password")
		return
	}

	valid, err := VerifyPassword(req.Password, user.PasswordHash)
	if err != nil || !valid {
		h.audit.Record(c.Request.Context(), &user.ID, nil, audit.EventLoginFailed, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
			"email_attempt": normalizedEmail,
		})
		middleware.RespondUnauthorized(c, "Invalid email or password")
		return
	}

	// Session rotation: Generate fresh random session token
	tokenPair, err := session.GenerateSessionToken()
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	expiresAt := time.Now().UTC().Add(session.DefaultSessionTTL)
	_, err = h.store.CreateSession(c.Request.Context(), tokenPair.TokenHash, user.ID, c.ClientIP(), c.Request.UserAgent(), expiresAt)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	// Set HttpOnly, Secure cookie
	session.SetSessionCookie(c.Writer, tokenPair.PlaintextToken, h.cookieConfig)

	h.audit.Record(c.Request.Context(), &user.ID, nil, audit.EventLoginSuccess, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
		"method": "password_argon2id",
	})

	c.JSON(http.StatusOK, gin.H{
		"message": "Authentication successful",
		"user": gin.H{
			"id":    user.ID,
			"email": user.Email,
		},
	})
}

// Logout invalidates session in storage and removes browser cookie.
func (h *Handler) Logout(c *gin.Context) {
	userID, _ := middleware.GetUserID(c)
	sessIDVal, exists := c.Get(middleware.ContextSessionIDKey)

	if exists {
		if sid, ok := sessIDVal.(string); ok {
			_ = h.store.DeleteSession(c.Request.Context(), sid)
		}
	}

	session.ClearSessionCookie(c.Writer, h.cookieConfig)

	if userID != uuid.Nil {
		h.audit.Record(c.Request.Context(), &userID, nil, audit.EventLogout, c.ClientIP(), c.Request.UserAgent(), nil)
	}

	c.JSON(http.StatusOK, gin.H{"message": "Logged out successfully"})
}

// GetSession returns current authenticated user profile.
func (h *Handler) GetSession(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	user, err := h.store.GetUserByID(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondUnauthorized(c, "User no longer exists")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"authenticated": true,
		"user": gin.H{
			"id":         user.ID,
			"email":      user.Email,
			"created_at": user.CreatedAt,
		},
	})
}

type ChangePasswordRequest struct {
	OldPassword string `json:"old_password" binding:"required"`
	NewPassword string `json:"new_password" binding:"required,min=10"`
}

// ChangePassword updates password for logged-in user after confirming old password.
func (h *Handler) ChangePassword(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	var req ChangePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	user, err := h.store.GetUserByID(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	valid, err := VerifyPassword(req.OldPassword, user.PasswordHash)
	if err != nil || !valid {
		middleware.RespondBadRequest(c, "INVALID_PASSWORD", "Existing password incorrect")
		return
	}

	newHash, err := HashPassword(req.NewPassword, DefaultParams)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	if err := h.store.UpdateUserPassword(c.Request.Context(), userID, newHash); err != nil {
		middleware.RespondInternalError(c)
		return
	}

	// Invalidate other sessions
	if err := h.store.DeleteUserSessions(c.Request.Context(), userID); err != nil {
		middleware.RespondInternalError(c)
		return
	}

	// Rotate and create fresh session for current client
	tokenPair, err := session.GenerateSessionToken()
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}
	expiresAt := time.Now().UTC().Add(session.DefaultSessionTTL)
	if _, err := h.store.CreateSession(c.Request.Context(), tokenPair.TokenHash, userID, c.ClientIP(), c.Request.UserAgent(), expiresAt); err != nil {
		middleware.RespondInternalError(c)
		return
	}
	session.SetSessionCookie(c.Writer, tokenPair.PlaintextToken, h.cookieConfig)

	h.audit.Record(c.Request.Context(), &userID, nil, audit.EventPasswordChanged, c.ClientIP(), c.Request.UserAgent(), nil)

	c.JSON(http.StatusOK, gin.H{"message": "Password updated successfully"})
}
