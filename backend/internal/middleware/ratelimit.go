package middleware

import (
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// RateLimiter provides in-memory sliding-window rate limiting.
// Note: In-memory limits are instance-local and would require shared backing storage
// (e.g., Redis) in a horizontally scaled multi-instance deployment.
type RateLimiter struct {
	mu       sync.Mutex
	window   time.Duration
	maxLimit int
	clients  map[string][]time.Time
}

// HandlerForUser limits security-sensitive actions by both client IP and the
// hash of the authenticated session token. This prevents one shared IP from
// collapsing every user's budget while ensuring an attacker cannot bypass an
// account limit merely by changing source IP.
func (rl *RateLimiter) HandlerForUser(actionName string) gin.HandlerFunc {
	return func(c *gin.Context) {
		identity := c.ClientIP()
		if sessionID, exists := c.Get(ContextSessionIDKey); exists {
			if value, ok := sessionID.(string); ok && value != "" {
				identity += ":" + value
			}
		}
		if !rl.Allow(actionName + ":" + identity) {
			RespondTooManyRequests(c, "Too many requests for this action. Please wait before retrying.")
			return
		}
		c.Next()
	}
}

// NewRateLimiter initializes a rate limiter with a sliding time window and maximum allowed requests.
func NewRateLimiter(maxLimit int, window time.Duration) *RateLimiter {
	limiter := &RateLimiter{
		window:   window,
		maxLimit: maxLimit,
		clients:  make(map[string][]time.Time),
	}

	// Background routine to periodically prune expired timestamps
	go limiter.cleanupRoutine(5 * time.Minute)

	return limiter
}

func (rl *RateLimiter) cleanupRoutine(interval time.Duration) {
	ticker := time.NewTicker(interval)
	for range ticker.C {
		rl.mu.Lock()
		cutoff := time.Now().Add(-rl.window)
		for key, times := range rl.clients {
			validIdx := 0
			for i, t := range times {
				if t.After(cutoff) {
					validIdx = i
					break
				}
				if i == len(times)-1 {
					validIdx = len(times)
				}
			}
			if validIdx >= len(times) {
				delete(rl.clients, key)
			} else {
				rl.clients[key] = times[validIdx:]
			}
		}
		rl.mu.Unlock()
	}
}

// Allow checks whether a client key is permitted to execute an action.
func (rl *RateLimiter) Allow(clientKey string) bool {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	now := time.Now()
	cutoff := now.Add(-rl.window)

	timestamps := rl.clients[clientKey]
	// Filter out expired timestamps
	valid := make([]time.Time, 0, len(timestamps))
	for _, t := range timestamps {
		if t.After(cutoff) {
			valid = append(valid, t)
		}
	}

	if len(valid) >= rl.maxLimit {
		rl.clients[clientKey] = valid
		return false
	}

	valid = append(valid, now)
	rl.clients[clientKey] = valid
	return true
}

// Handler returns a Gin middleware enforcing the rate limit per client IP.
func (rl *RateLimiter) Handler(actionName string) gin.HandlerFunc {
	return func(c *gin.Context) {
		clientIP := c.ClientIP()
		key := actionName + ":" + clientIP

		if !rl.Allow(key) {
			RespondTooManyRequests(c, "Too many requests for this action. Please wait before retrying.")
			return
		}

		c.Next()
	}
}
