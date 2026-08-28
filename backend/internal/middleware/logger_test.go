package middleware

import (
	"bytes"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
)

func TestRequestLoggerExcludesRequestBodyAndQuery(t *testing.T) {
	gin.SetMode(gin.TestMode)
	var output bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&output)
	t.Cleanup(func() { log.SetOutput(previous) })

	router := gin.New()
	router.Use(RequestLogger())
	router.POST("/login", func(c *gin.Context) { c.Status(http.StatusNoContent) })

	secret := "password-that-must-not-be-logged"
	request := httptest.NewRequest(http.MethodPost, "/login?token=query-secret", strings.NewReader(`{"password":"`+secret+`"}`))
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)

	assert.Equal(t, http.StatusNoContent, response.Code)
	assert.NotContains(t, output.String(), secret)
	assert.NotContains(t, output.String(), "query-secret")
	assert.Contains(t, output.String(), "path=/login")
}
