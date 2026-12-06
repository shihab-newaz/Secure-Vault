package middleware

import (
	"net/http"
	"sync/atomic"

	"github.com/gin-gonic/gin"
)

// HostGuard rejects any request whose Host header differs from the expected
// value. On a loopback server this blocks DNS-rebinding attacks, where a web
// page on an attacker domain resolves its own name to 127.0.0.1 to reach local
// services. An empty expected host rejects everything.
func HostGuard(expected *atomic.Value) gin.HandlerFunc {
	return func(c *gin.Context) {
		want, _ := expected.Load().(string)
		if want == "" || c.Request.Host != want {
			c.AbortWithStatusJSON(http.StatusMisdirectedRequest, gin.H{
				"error": gin.H{"code": "INVALID_HOST", "message": "Request host not allowed"},
			})
			return
		}
		c.Next()
	}
}
