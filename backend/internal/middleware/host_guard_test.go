package middleware

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

func TestHostGuard(t *testing.T) {
	gin.SetMode(gin.TestMode)
	expected := &atomic.Value{}
	expected.Store("")

	r := gin.New()
	r.Use(HostGuard(expected))
	r.GET("/ping", func(c *gin.Context) { c.String(http.StatusOK, "ok") })

	do := func(host string) int {
		req := httptest.NewRequest(http.MethodGet, "/ping", nil)
		req.Host = host
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		return w.Code
	}

	assert.Equal(t, http.StatusMisdirectedRequest, do("127.0.0.1:5000"), "unset host must reject all")

	expected.Store("127.0.0.1:5000")
	assert.Equal(t, http.StatusOK, do("127.0.0.1:5000"))
	assert.Equal(t, http.StatusMisdirectedRequest, do("evil.example:5000"))
	assert.Equal(t, http.StatusMisdirectedRequest, do("localhost:5000"))
	assert.Equal(t, http.StatusMisdirectedRequest, do("127.0.0.1:5001"))
}
