package middleware

import (
	"log"
	"net/http"
	"runtime/debug"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// RequestLogger generates a unique Request ID and logs request metadata while strictly excluding request bodies.
func RequestLogger() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()

		// Read or generate X-Request-ID
		reqID := c.GetHeader("X-Request-ID")
		if reqID == "" {
			reqID = uuid.New().String()
		}
		c.Header("X-Request-ID", reqID)
		c.Set("request_id", reqID)

		// Limit maximum request body size (e.g. 1 MB) to prevent denial of service
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)

		c.Next()

		latency := time.Since(start)
		status := c.Writer.Status()
		clientIP := c.ClientIP()
		method := c.Request.Method
		path := c.Request.URL.Path

		// Safe log line: Notice no request body or query string with sensitive values is printed!
		log.Printf("[HTTP] id=%s status=%d method=%s path=%s ip=%s duration=%s\n",
			reqID, status, method, path, clientIP, latency)
	}
}

// PanicRecovery recovers from any unhandled panics and outputs a clean 500 error envelope.
func PanicRecovery() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if err := recover(); err != nil {
				reqID, _ := c.Get("request_id")
				log.Printf("[PANIC RECOVERED] id=%v err=%v stack=%s\n", reqID, err, string(debug.Stack()))
				RespondInternalError(c)
			}
		}()
		c.Next()
	}
}

// CSRFProtection validates anti-CSRF custom headers on state-mutating requests.
func CSRFProtection() gin.HandlerFunc {
	return func(c *gin.Context) {
		method := c.Request.Method
		// Safe methods do not mutate state
		if method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions {
			c.Next()
			return
		}

		// Require custom X-Requested-With or X-CSRF-Token header which browsers disallow cross-origin without CORS preflight
		csrfHeader := c.GetHeader("X-CSRF-Token")
		reqWith := c.GetHeader("X-Requested-With")

		if csrfHeader == "" && reqWith == "" {
			// For requests using cookies, require the CSRF protection header
			if _, err := c.Cookie("sv_session"); err == nil {
				RespondForbidden(c, "Missing required CSRF protection header (X-CSRF-Token or X-Requested-With)")
				return
			}
		}

		c.Next()
	}
}
