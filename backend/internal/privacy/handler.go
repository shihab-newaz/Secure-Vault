package privacy

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/middleware"
	"github.com/securevault/securevault/backend/internal/session"
)

type Handler struct {
	store        database.Store
	audit        *audit.Service
	cookieConfig session.CookieConfig
}

func NewHandler(store database.Store, audit *audit.Service, cookieCfg session.CookieConfig) *Handler {
	return &Handler{
		store:        store,
		audit:        audit,
		cookieConfig: cookieCfg,
	}
}

type DeleteAccountRequest struct {
	Password string `json:"password" binding:"required"`
}

// Export compiles all user profile data, credentials metadata, and audit logs into a structured JSON archive.
func (h *Handler) Export(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	user, err := h.store.GetUserByID(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	creds, err := h.store.ListCredentialsMetadata(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	auditLogs, err := h.store.ListAuditEventsByUser(c.Request.Context(), userID, 500, 0)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	h.audit.Record(c.Request.Context(), &userID, nil, audit.EventAccountExported, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
		"credentials_count": len(creds),
		"audit_logs_count":  len(auditLogs),
	})

	c.Header("Content-Disposition", "attachment; filename=securevault-export-"+time.Now().Format("2006-01-02")+".json")
	c.JSON(http.StatusOK, gin.H{
		"exported_at": time.Now().UTC(),
		"notice":      "SecureVault GDPR-aligned structured data export.",
		"user": gin.H{
			"id":         user.ID,
			"email":      user.Email,
			"created_at": user.CreatedAt,
			"updated_at": user.UpdatedAt,
		},
		"credentials_metadata": creds,
		"audit_trail":          auditLogs,
	})
}

// Delete permanently cascades and removes the user's account, sessions, credentials, and recovery codes.
func (h *Handler) Delete(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	var req DeleteAccountRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	user, err := h.store.GetUserByID(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	valid, err := auth.VerifyPassword(req.Password, user.PasswordHash)
	if err != nil || !valid {
		middleware.RespondUnauthorized(c, "Password confirmation failed")
		return
	}

	// Audit account deletion before purging user
	h.audit.Record(c.Request.Context(), &userID, nil, audit.EventAccountDeleted, c.ClientIP(), c.Request.UserAgent(), map[string]interface{}{
		"email": user.Email,
	})

	// Cascade delete
	if err := h.store.DeleteUser(c.Request.Context(), userID); err != nil {
		middleware.RespondInternalError(c)
		return
	}

	// Clear session cookie
	session.ClearSessionCookie(c.Writer, h.cookieConfig)

	c.JSON(http.StatusOK, gin.H{
		"message": "Account and all associated credentials permanently erased in accordance with GDPR right to erasure.",
	})
}
