CREATE TABLE credentials (
    account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    normalized TEXT UNIQUE NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    iterations INTEGER NOT NULL,
    registered_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
    digest TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX session_owner ON sessions(account_id);
--> statement-breakpoint
CREATE INDEX session_expiry ON sessions(expires_at);
--> statement-breakpoint
CREATE TABLE auth_limits (
    key TEXT PRIMARY KEY NOT NULL,
    attempts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX limit_expiry ON auth_limits(expires_at);
