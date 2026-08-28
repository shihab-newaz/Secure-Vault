package session

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
)

const (
	DefaultCookieName      = "sv_session"
	DefaultSessionTTL      = 24 * time.Hour
	MaxSessionTTL          = 7 * 24 * time.Hour
	SessionTokenByteLength = 32
)

var (
	ErrSessionNotFound = errors.New("session not found or expired")
	ErrInvalidToken    = errors.New("invalid session token format")
)

// Session represents an active authenticated session.
type Session struct {
	ID           string    `json:"id"` // SHA-256 hash of plaintext token
	UserID       uuid.UUID `json:"user_id"`
	IPAddress    string    `json:"ip_address"`
	UserAgent    string    `json:"user_agent"`
	ExpiresAt    time.Time `json:"expires_at"`
	CreatedAt    time.Time `json:"created_at"`
	LastActiveAt time.Time `json:"last_active_at"`
}

// TokenPair holds the raw token delivered to the browser cookie and the hash stored in PostgreSQL.
type TokenPair struct {
	PlaintextToken string
	TokenHash      string
}

// GenerateSessionToken creates a cryptographically secure random 32-byte token and its SHA-256 hash.
func GenerateSessionToken() (*TokenPair, error) {
	bytes := make([]byte, SessionTokenByteLength)
	if _, err := rand.Read(bytes); err != nil {
		return nil, fmt.Errorf("failed to generate random session token: %w", err)
	}

	plaintext := hex.EncodeToString(bytes)
	hash := HashToken(plaintext)

	return &TokenPair{
		PlaintextToken: plaintext,
		TokenHash:      hash,
	}, nil
}

// HashToken computes a deterministic SHA-256 hash of the session token.
func HashToken(plaintext string) string {
	sum := sha256.Sum256([]byte(plaintext))
	return hex.EncodeToString(sum[:])
}

// CookieConfig encapsulates secure cookie policies.
type CookieConfig struct {
	Name     string
	Path     string
	Domain   string
	Secure   bool
	HTTPOnly bool
	SameSite http.SameSite
	MaxAge   int
}

// DefaultCookieConfig returns defensive defaults aligned with modern OWASP session guidelines.
func DefaultCookieConfig(isProduction bool) CookieConfig {
	return CookieConfig{
		Name:     DefaultCookieName,
		Path:     "/",
		Domain:   "",
		Secure:   isProduction, // True in production over HTTPS
		HTTPOnly: true,         // Inaccessible to browser JavaScript / XSS
		SameSite: http.SameSiteLaxMode,
		MaxAge:   int(DefaultSessionTTL.Seconds()),
	}
}

// SetSessionCookie applies the HttpOnly, Secure session cookie onto the response writer.
func SetSessionCookie(w http.ResponseWriter, token string, cfg CookieConfig) {
	cookie := &http.Cookie{
		Name:     cfg.Name,
		Value:    token,
		Path:     cfg.Path,
		Domain:   cfg.Domain,
		MaxAge:   cfg.MaxAge,
		Expires:  time.Now().Add(time.Duration(cfg.MaxAge) * time.Second),
		Secure:   cfg.Secure,
		HttpOnly: cfg.HTTPOnly,
		SameSite: cfg.SameSite,
	}
	http.SetCookie(w, cookie)
}

// ClearSessionCookie invalidates the cookie in the user's browser upon logout.
func ClearSessionCookie(w http.ResponseWriter, cfg CookieConfig) {
	cookie := &http.Cookie{
		Name:     cfg.Name,
		Value:    "",
		Path:     cfg.Path,
		Domain:   cfg.Domain,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0),
		Secure:   cfg.Secure,
		HttpOnly: cfg.HTTPOnly,
		SameSite: cfg.SameSite,
	}
	http.SetCookie(w, cookie)
}
