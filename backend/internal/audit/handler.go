package audit

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"
	"github.com/securevault/securevault/backend/internal/middleware"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

// List returns sanitized security audit events for the authenticated user.
func (h *Handler) List(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	limit := 50
	offset := 0

	if l := c.Query("limit"); l != "" {
		if val, err := strconv.Atoi(l); err == nil && val > 0 && val <= 100 {
			limit = val
		}
	}

	if o := c.Query("offset"); o != "" {
		if val, err := strconv.Atoi(o); err == nil && val >= 0 {
			offset = val
		}
	}

	events, err := h.service.List(c.Request.Context(), userID, limit, offset)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"audit_events": events,
		"limit":        limit,
		"offset":       offset,
	})
}
