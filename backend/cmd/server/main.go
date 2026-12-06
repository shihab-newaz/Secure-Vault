package main

import (
	"context"
	"crypto/rand"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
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
	storageType := strings.ToLower(getEnv("STORAGE_MODE", "memory"))
	desktop := loadDesktopConfig()
	if desktop.Enabled {
		// The desktop shell picks a free loopback port unless told otherwise.
		port = getEnv("PORT", "0")
		env = "desktop"
		storageType = "sqlite"
	}

	if isProduction || desktop.Enabled {
		gin.SetMode(gin.ReleaseMode)
	}

	// 1. Initialize Application Cryptography Key
	encKeyBase64, err := readEncryptionKey()
	if err != nil {
		log.Fatalf("FATAL: %v", err)
	}
	var cipherEngine *crypto.CipherEngine

	if encKeyBase64 == "" {
		if isProduction || storageType == "postgres" || storageType == "sqlite" {
			log.Fatal("FATAL: CREDENTIAL_ENCRYPTION_KEY must be set for production or persistent storage")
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

	// 2. Initialize the explicitly selected storage backend.
	var store database.Store
	dbURL := os.Getenv("DATABASE_URL")

	if isProduction && storageType != "postgres" {
		log.Fatal("FATAL: STORAGE_MODE must be postgres in production")
	}

	switch storageType {
	case "postgres":
		if dbURL == "" {
			log.Fatal("FATAL: DATABASE_URL must be set when STORAGE_MODE=postgres")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		pgStore, pgErr := database.NewPostgresStore(ctx, dbURL)
		cancel()
		if pgErr != nil {
			log.Fatalf("FATAL: Could not connect to PostgreSQL: %v", pgErr)
		}
		if err := pgStore.AutoMigrate(context.Background()); err != nil {
			pgStore.Close()
			log.Fatalf("FATAL: database migration failed: %v", err)
		}
		store = pgStore
		log.Println("[INFO] Connected to PostgreSQL successfully.")
	case "sqlite":
		sqlitePath := os.Getenv("SQLITE_PATH")
		if sqlitePath == "" {
			log.Fatal("FATAL: SQLITE_PATH must be set when STORAGE_MODE=sqlite")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		sqliteStore, sqlErr := database.NewSQLiteStore(ctx, sqlitePath)
		cancel()
		if sqlErr != nil {
			log.Fatalf("FATAL: Could not open SQLite database: %v", sqlErr)
		}
		if err := sqliteStore.AutoMigrate(context.Background()); err != nil {
			sqliteStore.Close()
			log.Fatalf("FATAL: database migration failed: %v", err)
		}
		store = sqliteStore
		log.Println("[INFO] Opened local SQLite vault database.")
	case "memory":
		store = database.NewMemoryStore()
		log.Println("[WARN] Running with volatile in-memory storage; data will be lost on restart.")
	default:
		log.Fatalf("FATAL: unsupported STORAGE_MODE %q (expected postgres, sqlite or memory)", storageType)
	}
	defer store.Close()

	// 3. Configure Cookie Security
	cookieSecure := isProduction
	if secStr := os.Getenv("COOKIE_SECURE"); secStr != "" && !isProduction && !desktop.Enabled {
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
	loginLimiter := middleware.NewRateLimiter(getEnvInt("RATE_LIMIT_LOGIN_ATTEMPTS", 10), 5*time.Minute)
	disclosureLimiter := middleware.NewRateLimiter(getEnvInt("RATE_LIMIT_DISCLOSURE_ATTEMPTS", 5), 5*time.Minute)
	recoveryLimiter := middleware.NewRateLimiter(getEnvInt("RATE_LIMIT_RECOVERY_ATTEMPTS", 3), 15*time.Minute)

	// 7. Setup Router and Middlewares
	router := gin.New()
	if err := router.SetTrustedProxies(nil); err != nil {
		log.Fatalf("FATAL: failed to configure trusted proxies: %v", err)
	}
	if desktop.Enabled {
		// Reject requests whose Host is not our loopback listener (DNS-rebinding defence).
		// The allowed host is filled in once the listener has its port.
		router.Use(middleware.HostGuard(desktop.allowedHost))
	}
	router.Use(middleware.RequestLogger())
	router.Use(middleware.PanicRecovery())
	router.Use(middleware.SecurityHeaders(isProduction))

	// CORS Setup
	allowedOriginsEnv := getEnv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:3000")
	allowedOrigins := strings.Split(allowedOriginsEnv, ",")
	if desktop.Enabled {
		// The desktop UI is served same-origin, so no cross-origin access is granted.
		// gin-contrib/cors rejects an empty list, so use an origin no browser can send.
		allowedOrigins = []string{"http://securevault.invalid"}
	}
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
			creds.POST("/:id/copy", disclosureLimiter.HandlerForUser("copy"), credHandler.Copy)
			creds.POST("/:id/reveal", disclosureLimiter.HandlerForUser("reveal"), credHandler.Reveal)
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

	if desktop.Enabled && desktop.StaticDir != "" {
		if err := mountStaticUI(router, desktop.StaticDir); err != nil {
			log.Fatalf("FATAL: %v", err)
		}
	}

	// 8. Graceful Server Start and Shutdown
	bindAddr := getEnv("BIND_ADDRESS", "")
	if desktop.Enabled {
		bindAddr = "127.0.0.1"
	}
	listener, err := net.Listen("tcp", net.JoinHostPort(bindAddr, port))
	if err != nil {
		log.Fatalf("FATAL: failed to listen: %v", err)
	}
	srv := &http.Server{
		Handler:      router,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	if desktop.Enabled {
		desktop.allowedHost.Store(listener.Addr().String())
	}

	go func() {
		log.Printf("[INFO] SecureVault Backend started on %s (%s mode, storage: %s)\n", listener.Addr(), env, storageType)
		if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server Serve error: %v", err)
		}
	}()

	// Listen for interrupt signals
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	if desktop.Enabled {
		announceDesktopReady(listener.Addr().String())
		go exitWhenParentGone(quit)
	}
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

func getEnvInt(key string, defaultVal int) int {
	value := os.Getenv(key)
	if value == "" {
		return defaultVal
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 || parsed > 10000 {
		log.Fatalf("FATAL: %s must be an integer between 1 and 10000", key)
	}
	return parsed
}
