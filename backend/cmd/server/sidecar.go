package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"

	"github.com/gin-gonic/gin"
)

// desktopConfig holds settings for running as the sidecar of the Electron shell.
//
// In desktop mode the server:
//   - binds only to 127.0.0.1 on a port chosen by the OS,
//   - stores data in a local SQLite file (SQLITE_PATH),
//   - reads the encryption key from stdin instead of the environment,
//   - serves the built React UI from STATIC_DIR on the same origin as the API,
//   - rejects requests whose Host header is not its own loopback address,
//   - exits when stdin closes, so it never outlives the desktop shell.
type desktopConfig struct {
	Enabled     bool
	StaticDir   string
	allowedHost *atomic.Value
}

func loadDesktopConfig() desktopConfig {
	enabled := strings.EqualFold(os.Getenv("DESKTOP_MODE"), "true")
	host := &atomic.Value{}
	host.Store("")
	return desktopConfig{
		Enabled:     enabled,
		StaticDir:   os.Getenv("STATIC_DIR"),
		allowedHost: host,
	}
}

var stdin = bufio.NewReader(os.Stdin)

// readEncryptionKey returns the base64 key from the environment, or from the
// first line of stdin when CREDENTIAL_ENCRYPTION_KEY_SOURCE=stdin (always the
// case in desktop mode). Reading from stdin keeps the key out of the process
// environment, which other tools can inspect.
func readEncryptionKey() (string, error) {
	source := strings.ToLower(os.Getenv("CREDENTIAL_ENCRYPTION_KEY_SOURCE"))
	if strings.EqualFold(os.Getenv("DESKTOP_MODE"), "true") {
		source = "stdin"
	}
	if source != "stdin" {
		return os.Getenv("CREDENTIAL_ENCRYPTION_KEY"), nil
	}
	line, err := stdin.ReadString('\n')
	if err != nil && !(errors.Is(err, io.EOF) && line != "") {
		return "", fmt.Errorf("failed to read CREDENTIAL_ENCRYPTION_KEY from stdin: %w", err)
	}
	key := strings.TrimSpace(line)
	if key == "" {
		return "", errors.New("empty CREDENTIAL_ENCRYPTION_KEY received on stdin")
	}
	return key, nil
}

// announceDesktopReady prints the one line the Electron shell waits for.
func announceDesktopReady(addr string) {
	fmt.Fprintf(os.Stdout, "SECUREVAULT_READY http://%s\n", addr)
}

// exitWhenParentGone triggers a graceful shutdown when stdin reaches EOF, which
// happens when the Electron process exits or crashes.
func exitWhenParentGone(quit chan<- os.Signal) {
	_, _ = io.Copy(io.Discard, stdin)
	quit <- syscall.SIGTERM
}

// mountStaticUI serves the built single-page app. Unknown non-API paths fall
// back to index.html so client-side routes keep working.
func mountStaticUI(router *gin.Engine, dir string) error {
	absDir, err := filepath.Abs(dir)
	if err != nil {
		return fmt.Errorf("invalid STATIC_DIR: %w", err)
	}
	index := filepath.Join(absDir, "index.html")
	if _, err := os.Stat(index); err != nil {
		return fmt.Errorf("STATIC_DIR has no index.html: %w", err)
	}
	fileServer := http.FileServer(http.Dir(absDir))

	router.NoRoute(func(c *gin.Context) {
		path := c.Request.URL.Path
		if strings.HasPrefix(path, "/api/") || (c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead) {
			c.JSON(http.StatusNotFound, gin.H{"error": gin.H{"code": "NOT_FOUND", "message": "Not found"}})
			return
		}
		// http.Dir rejects ".." traversal; only serve regular files that exist.
		clean := filepath.Join(absDir, filepath.FromSlash(filepath.Clean("/"+path)))
		if info, err := os.Stat(clean); err == nil && !info.IsDir() && strings.HasPrefix(clean, absDir+string(filepath.Separator)) {
			if strings.HasPrefix(path, "/assets/") {
				c.Header("Cache-Control", "public, max-age=31536000, immutable")
			}
			fileServer.ServeHTTP(c.Writer, c.Request)
			return
		}
		c.Header("Cache-Control", "no-store")
		c.File(index)
	})
	return nil
}
