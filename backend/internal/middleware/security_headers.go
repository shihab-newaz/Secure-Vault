package middleware

import (
	"github.com/gin-gonic/gin"
)

// SecurityHeaders applies OWASP-aligned HTTP security headers to all responses.
func SecurityHeaders(isProduction bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Content Security Policy
		// Restricts sources of content to prevent XSS and data injection attacks.
		c.Header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self' http://localhost:* https:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'")

		// Prevent MIME-type sniffing
		c.Header("X-Content-Type-Options", "nosniff")

		// Prevent site from being embedded into iframe (Anti-Clickjacking)
		c.Header("X-Frame-Options", "DENY")

		// Referrer policy
		c.Header("Referrer-Policy", "strict-origin-when-cross-origin")

		// Restrict browser features and APIs
		c.Header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), screen-wake-lock=()")

		// Cross-Origin Resource Policy
		c.Header("Cross-Origin-Resource-Policy", "same-site")

		// HTTP Strict Transport Security in production
		if isProduction {
			c.Header("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload")
		}

		c.Next()
	}
}
