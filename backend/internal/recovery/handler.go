package recovery

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/securevault/securevault/backend/internal/middleware"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

type RecoverRequest struct {
	Email        string `json:"email" binding:"required,email"`
	RecoveryCode string `json:"recovery_code" binding:"required"`
	NewPassword  string `json:"new_password" binding:"required,min=10"`
}

// Recover resets user password using a one-time recovery code.
func (h *Handler) Recover(c *gin.Context) {
	var req RecoverRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	err := h.service.RecoverAccount(c.Request.Context(), strings.ToLower(strings.TrimSpace(req.Email)), req.RecoveryCode, req.NewPassword, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		middleware.RespondBadRequest(c, "RECOVERY_FAILED", "Invalid recovery code or account email")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Account recovered successfully. Please log in with your new password.",
	})
}
