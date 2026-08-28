package credential

import (
	"errors"
	"fmt"
	"net/url"
	"strings"

	"github.com/securevault/securevault/backend/internal/database"
)

var (
	ErrInvalidCredentialType = errors.New("invalid credential type")
	ErrMissingName           = errors.New("credential name is required")
	ErrMissingSecretField    = errors.New("at least one sensitive secret field must be provided")
	ErrFieldNotFound         = errors.New("requested field not found in credential payload")
)

type WebsitePayload struct {
	URL      string `json:"url"`
	Username string `json:"username"`
	Password string `json:"password"`
	Notes    string `json:"notes"`
}

type ApplicationPayload struct {
	Username   string `json:"username"`
	Password   string `json:"password"`
	LicenseKey string `json:"license_key"`
	Notes      string `json:"notes"`
}

type APIPayload struct {
	Provider  string `json:"provider"`
	Endpoint  string `json:"endpoint"`
	APIKey    string `json:"api_key"`
	APISecret string `json:"api_secret"`
	Notes     string `json:"notes"`
}

type DatabasePayload struct {
	Engine       string `json:"engine"`
	Host         string `json:"host"`
	Port         int    `json:"port"`
	DatabaseName string `json:"database_name"`
	Username     string `json:"username"`
	Password     string `json:"password"`
	SSLMode      string `json:"ssl_mode"`
	Notes        string `json:"notes"`
}

type GenericPayload struct {
	Username string `json:"username"`
	Secret   string `json:"secret"`
	Notes    string `json:"notes"`
}

var ValidDBEngines = map[string]bool{
	"PostgreSQL":           true,
	"MySQL":                true,
	"MariaDB":              true,
	"Microsoft SQL Server": true,
	"Oracle":               true,
	"MongoDB":              true,
	"Other":                true,
}

// ValidatePayload ensures credential fields adhere to type-specific constraints.
func ValidatePayload(credType database.CredentialType, name string, payload map[string]interface{}) error {
	if strings.TrimSpace(name) == "" {
		return ErrMissingName
	}

	switch credType {
	case database.CredentialTypeWebsite:
		rawURL, _ := payload["url"].(string)
		if rawURL != "" {
			if _, err := url.ParseRequestURI(rawURL); err != nil {
				return fmt.Errorf("invalid website URL: %w", err)
			}
		}
	case database.CredentialTypeDatabase:
		engine, _ := payload["engine"].(string)
		if engine != "" && !ValidDBEngines[engine] {
			return fmt.Errorf("unsupported database engine: %s", engine)
		}
	case database.CredentialTypeApplication, database.CredentialTypeAPI, database.CredentialTypeGeneric:
		// Acceptable standard types
	default:
		return ErrInvalidCredentialType
	}

	return nil
}

// MaskPayload returns a copy of the payload with sensitive secret values replaced with bullet placeholders.
func MaskPayload(credType database.CredentialType, payload map[string]interface{}) map[string]interface{} {
	masked := make(map[string]interface{})
	for k, v := range payload {
		masked[k] = v
	}

	const maskBullets = "••••••••••••"

	switch credType {
	case database.CredentialTypeWebsite:
		if _, ok := masked["password"]; ok {
			masked["password"] = maskBullets
		}
	case database.CredentialTypeApplication:
		if _, ok := masked["password"]; ok {
			masked["password"] = maskBullets
		}
		if _, ok := masked["license_key"]; ok {
			masked["license_key"] = maskBullets
		}
	case database.CredentialTypeAPI:
		if _, ok := masked["api_key"]; ok {
			masked["api_key"] = maskBullets
		}
		if _, ok := masked["api_secret"]; ok {
			masked["api_secret"] = maskBullets
		}
	case database.CredentialTypeDatabase:
		if _, ok := masked["password"]; ok {
			masked["password"] = maskBullets
		}
	case database.CredentialTypeGeneric:
		if _, ok := masked["secret"]; ok {
			masked["secret"] = maskBullets
		}
	}

	return masked
}
