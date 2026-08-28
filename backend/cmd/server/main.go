package main

import (
	"context"
	"crypto/rand"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/securevault/securevault/backend/internal/audit"
	"github.com/securevault/securevault/backend/internal/auth"
	"github.com/securevault/securevault/backend/internal/credential"
	"github.com/securevault/securevault/backend/internal/crypto"
	"github.com/securevault/securevault/backend/internal/database"
	"github.com/securevault/securevault/backend/internal/middleware"
	"github.com/securevault/securevault/backend/internal/privacy"
	"github.com/securevault/securevault/backend/internal/recovery"
	"github.com/securevault/securevault/backend/internal/session"
)

func main() {
	port := getEnv("PORT", "8080")
	env := getEnv("ENVIRONMENT", "development")
	isProduction := env == "production"

	if isProduction {
		gin.SetMode(gin.ReleaseMode)
	}

	// 1. Initialize Application Cryptography Key
	encKeyBase64 := os.Getenv("CREDENTIAL_ENCRYPTION_KEY")
	var cipherEngine *crypto.CipherEngine
	var err error

	if encKeyBase64 == "" {
		if isProduction {
			log.Fatal("FATAL: CREDENTIAL_ENCRYPTION_KEY environment variable must be set in production.")
		}
		// In development, generate an ephemeral 32-byte key if not provided
		log.Println("[WARN] CREDENTIAL_ENCRYPTION_KEY not set. Generating ephemeral 32-byte development key.")
		devKey := make([]byte, 32)
		if _, err := rand.Read(devKey); err != nil {
			log.Fatalf("Failed to generate random key: %v", err)
		}
		cipherEngine, err = crypto.NewCipherEngine(devKey)
	} else {
		cipherEngine, err = crypto.NewCipherEngineFromBase64(encKeyBase64)
	}
	if err != nil {
		log.Fatalf("FATAL: Failed to initialize AES-256-GCM cipher engine: %v", err)
	}

	// 2. Initialize Database Store (PostgreSQL with graceful fallback to MemoryStore)
	var store database.Store
	storageType := "memory"
	dbURL := os.Getenv("DATABASE_URL")

	if dbURL != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		pgStore, pgErr := database.NewPostgresStore(ctx, dbURL)
		cancel()
		if pgErr != nil {
			log.Printf("[WARN] Could not connect to PostgreSQL (%v). Falling back to thread-safe in-memory store for development/demo.", pgErr)
			store = database.NewMemoryStore()
		} else {
			// Run automigration
			if err := pgStore.AutoMigrate(context.Background()); err != nil {
				log.Printf("[WARN] AutoMigrate error: %v", err)
			}
			store = pgStore
			storageType = "postgresql"
			log.Println("[INFO] Connected to PostgreSQL successfully.")
		}
	} else {
		log.Println("[INFO] DATABASE_URL not set. Running with thread-safe in-memory store.")
		store = database.NewMemoryStore()
	}
	defer store.Close()

	// 3. Configure Cookie Security
	cookieSecure := isProduction
	if secStr := os.Getenv("COOKIE_SECURE"); secStr != "" {
		cookieSecure = strings.ToLower(secStr) == "true"
	}
	cookieConfig := session.DefaultCookieConfig(cookieSecure)

	// 4. Initialize Domain Services
	auditService := audit.NewService(store)
	recoveryService := recovery.NewService(store, auditService)
	credService := credential.NewService(store, cipherEngine, auditService)

	// 5. Initialize HTTP Handlers
	authHandler := auth.NewHandler(store, auditService, recoveryService, cookieConfig)
	recoveryHandler := recovery.NewHandler(recoveryService)
	credHandler := credential.NewHandler(credService)
	auditHandler := audit.NewHandler(auditService)
	privacyHandler := privacy.NewHandler(store, auditService, cookieConfig)

	// 6. Rate Limiters
	loginLimiter := middleware.NewRateLimiter(10, 5*time.Minute)
	revealLimiter := middleware.NewRateLimiter(5, 5*time.Minute)
	recoveryLimiter := middleware.NewRateLimiter(3, 15*time.Minute)

	// 7. Setup Router and Middlewares
	router := gin.New()
	router.Use(middleware.RequestLogger())
	router.Use(middleware.PanicRecovery())
	router.Use(middleware.SecurityHeaders(isProduction))

	// CORS Setup
	allowedOriginsEnv := getEnv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000")
	allowedOrigins := strings.Split(allowedOriginsEnv, ",")
	router.Use(cors.New(cors.Config{
		AllowOrigins:     allowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Accept", "Authorization", "X-CSRF-Token", "X-Requested-With", "X-Request-ID"},
		ExposeHeaders:    []string{"Content-Length", "X-Request-ID", "Content-Disposition"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	router.Use(middleware.CSRFProtection())

	// Health Endpoint
	router.GET("/health", func(c *gin.Context) {
		dbStatus := "connected"
		if err := store.Ping(c.Request.Context()); err != nil {
			dbStatus = "degraded"
		}
		c.JSON(http.StatusOK, gin.H{
			"status":      "healthy",
			"database":    dbStatus,
			"storage":     storageType,
			"environment": env,
			"timestamp":   time.Now().UTC().Format(time.RFC3339),
		})
	})

	// API Routes
	api := router.Group("/api")
	{
		// Authentication & Vault Initialization
		api.GET("/auth/status", authHandler.Status)
		api.POST("/auth/setup", authHandler.Setup)
		api.POST("/auth/login", loginLimiter.Handler("login"), authHandler.Login)
		api.POST("/auth/recover", recoveryLimiter.Handler("recovery"), recoveryHandler.Recover)

		// Protected Auth Endpoints
		authGroup := api.Group("/auth")
		authGroup.Use(middleware.RequireAuth(store))
		{
			authGroup.GET("/session", authHandler.GetSession)
			authGroup.POST("/logout", authHandler.Logout)
			authGroup.PUT("/password", authHandler.ChangePassword)
		}

		// Protected Credential Endpoints
		creds := api.Group("/credentials")
		creds.Use(middleware.RequireAuth(store))
		{
			creds.GET("", credHandler.List)
			creds.POST("", credHandler.Create)
			creds.GET("/:id", credHandler.Get)
			creds.PUT("/:id", credHandler.Update)
			creds.DELETE("/:id", credHandler.Delete)
			creds.POST("/:id/copy", credHandler.Copy)
			creds.POST("/:id/reveal", revealLimiter.Handler("reveal"), credHandler.Reveal)
		}

		// Protected Audit Log Endpoints
		auditGroup := api.Group("/audit-events")
		auditGroup.Use(middleware.RequireAuth(store))
		{
			auditGroup.GET("", auditHandler.List)
		}

		// Protected Privacy & GDPR Endpoints
		accountGroup := api.Group("/account")
		accountGroup.Use(middleware.RequireAuth(store))
		{
			accountGroup.GET("/export", privacyHandler.Export)
			accountGroup.DELETE("", privacyHandler.Delete)
		}
	}

	// 8. Graceful Server Start and Shutdown
	srv := &http.Server{
		Addr:         ":" + port,
		Handler:      router,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	go func() {
		log.Printf("[INFO] SecureVault Backend started on port %s (%s mode, storage: %s)\n", port, env, storageType)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server ListenAndServe error: %v", err)
		}
	}()

	// Listen for interrupt signals
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("[INFO] Shutting down SecureVault gracefully...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("Server forced shutdown: %v", err)
	}
	log.Println("[INFO] SecureVault Backend exited cleanly.")
}

func getEnv(key, defaultVal string) string {
	if val := os.Getenv(key); val != "" {
		return val
	}
	return defaultVal
}
