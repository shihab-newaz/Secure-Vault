package credential

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/middleware"
)

type Handler struct {
	service *Service
}

func NewHandler(service *Service) *Handler {
	return &Handler{service: service}
}

type CreateCredentialRequest struct {
	Type    database.CredentialType `json:"type" binding:"required"`
	Name    string                  `json:"name" binding:"required"`
	Payload map[string]interface{}  `json:"payload" binding:"required"`
}

type CopyRequest struct {
	Field    string `json:"field" binding:"required"`
	Password string `json:"password" binding:"required"`
}

type RevealRequest struct {
	Field    string `json:"field" binding:"required"`
	Password string `json:"password" binding:"required"`
}

// List returns safe metadata for all credentials belonging to the authenticated user.
func (h *Handler) List(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	items, err := h.service.List(c.Request.Context(), userID)
	if err != nil {
		middleware.RespondInternalError(c)
		return
	}

	if items == nil {
		items = []*database.CredentialMetadata{}
	}

	c.JSON(http.StatusOK, gin.H{"credentials": items})
}

// Create validates, encrypts payload with AES-256-GCM, and persists record.
func (h *Handler) Create(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	var req CreateCredentialRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	res, err := h.service.Create(c.Request.Context(), userID, req.Type, req.Name, req.Payload, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		middleware.RespondBadRequest(c, "CREATION_FAILED", err.Error())
		return
	}

	c.JSON(http.StatusCreated, res)
}

// Get returns credential details with sensitive fields masked.
func (h *Handler) Get(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		middleware.RespondBadRequest(c, "INVALID_ID", "Malformed credential ID")
		return
	}

	res, err := h.service.GetMasked(c.Request.Context(), id, userID)
	if err != nil {
		middleware.RespondNotFound(c, "Credential not found")
		return
	}

	c.JSON(http.StatusOK, res)
}

// Update re-encrypts updated credential with a new random nonce.
func (h *Handler) Update(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		middleware.RespondBadRequest(c, "INVALID_ID", "Malformed credential ID")
		return
	}

	var req CreateCredentialRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	res, err := h.service.Update(c.Request.Context(), id, userID, req.Type, req.Name, req.Payload, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		middleware.RespondBadRequest(c, "UPDATE_FAILED", err.Error())
		return
	}

	c.JSON(http.StatusOK, res)
}

// Delete permanently deletes a credential.
func (h *Handler) Delete(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		middleware.RespondBadRequest(c, "INVALID_ID", "Malformed credential ID")
		return
	}

	if err := h.service.Delete(c.Request.Context(), id, userID, c.ClientIP(), c.Request.UserAgent()); err != nil {
		middleware.RespondNotFound(c, "Credential not found")
		return
	}

	c.JSON(http.StatusOK, gin.H{"message": "Credential deleted successfully"})
}

// Copy decrypts the requested field for clipboard copying and audits the action.
func (h *Handler) Copy(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		middleware.RespondBadRequest(c, "INVALID_ID", "Malformed credential ID")
		return
	}

	var req CopyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	val, err := h.service.CopyField(c.Request.Context(), id, userID, req.Field, req.Password, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		if errors.Is(err, ErrUnauthorized) {
			middleware.RespondUnauthorized(c, "Password confirmation failed")
			return
		}
		middleware.RespondNotFound(c, "Credential or requested field not found")
		return
	}

	c.JSON(http.StatusOK, gin.H{"value": val})
}

// Reveal requires user password re-authentication before disclosing a secret.
func (h *Handler) Reveal(c *gin.Context) {
	userID, err := middleware.GetUserID(c)
	if err != nil {
		middleware.RespondUnauthorized(c, "")
		return
	}

	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		middleware.RespondBadRequest(c, "INVALID_ID", "Malformed credential ID")
		return
	}

	var req RevealRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		middleware.RespondBadRequest(c, "INVALID_INPUT", err.Error())
		return
	}

	val, err := h.service.RevealField(c.Request.Context(), id, userID, req.Field, req.Password, c.ClientIP(), c.Request.UserAgent())
	if err != nil {
		if err == ErrUnauthorized {
			middleware.RespondUnauthorized(c, "Password confirmation failed")
			return
		}
		middleware.RespondNotFound(c, "Credential or requested field not found")
		return
	}

	c.JSON(http.StatusOK, gin.H{"value": val})
}
