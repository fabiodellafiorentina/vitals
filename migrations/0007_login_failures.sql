-- Guessing limits (see beginAttempt in src/http.ts): wrong codes/passwords per IP in a 15-minute window.
-- Moved from KV, whose read-then-write counter let parallel requests slip past the limit; D1 updates are atomic.
CREATE TABLE login_failures (
	ip       TEXT PRIMARY KEY,
	failures INTEGER NOT NULL,
	reset_at INTEGER NOT NULL  -- unix ms; the row is dropped after this
);
