package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// APIErrorEnvelope provides consistent, standardized JSON error responses.
// Prevents internal database errors, stack traces, and sensitive diagnostic data from leaking to clients.
type APIErrorEnvelope struct {
	Error APIErrorDetail `json:"error"`
}

type APIErrorDetail struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// RespondError sends a standardized error response with the provided status code, error code, and user-facing message.
func RespondError(c *gin.Context, statusCode int, code, message string) {
	c.JSON(statusCode, APIErrorEnvelope{
		Error: APIErrorDetail{
			Code:    code,
			Message: message,
		},
	})
	c.Abort()
}

func RespondUnauthorized(c *gin.Context, message string) {
	if message == "" {
		message = "Authentication required or session expired"
	}
	RespondError(c, http.StatusUnauthorized, "UNAUTHORIZED", message)
}

func RespondForbidden(c *gin.Context, message string) {
	RespondError(c, http.StatusForbidden, "FORBIDDEN", message)
}

func RespondNotFound(c *gin.Context, message string) {
	RespondError(c, http.StatusNotFound, "NOT_FOUND", message)
}

func RespondBadRequest(c *gin.Context, code, message string) {
	if code == "" {
		code = "BAD_REQUEST"
	}
	RespondError(c, http.StatusBadRequest, code, message)
}

func RespondTooManyRequests(c *gin.Context, message string) {
	if message == "" {
		message = "Rate limit exceeded. Please wait before retrying."
	}
	RespondError(c, http.StatusTooManyRequests, "RATE_LIMIT_EXCEEDED", message)
}

func RespondInternalError(c *gin.Context) {
	RespondError(c, http.StatusInternalServerError, "INTERNAL_ERROR", "An unexpected error occurred. Please try again later.")
}
