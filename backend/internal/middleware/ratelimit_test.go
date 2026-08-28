package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

func TestRateLimiter_EnforcesLimit(t *testing.T) {
	gin.SetMode(gin.TestMode)

	// Allow 3 requests per 2 seconds
	limiter := NewRateLimiter(3, 2*time.Second)

	router := gin.New()
	router.POST("/test", limiter.Handler("test_action"), func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodPost, "/test", nil)
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusOK, rec.Code)
	}

	// 4th request must be blocked
	reqBlocked := httptest.NewRequest(http.MethodPost, "/test", nil)
	recBlocked := httptest.NewRecorder()
	router.ServeHTTP(recBlocked, reqBlocked)
	assert.Equal(t, http.StatusTooManyRequests, recBlocked.Code)
	assert.Contains(t, recBlocked.Body.String(), "RATE_LIMIT_EXCEEDED")
}
