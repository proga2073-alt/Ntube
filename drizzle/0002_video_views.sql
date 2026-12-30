CREATE TABLE video_views (
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (video_id, account_id)
);
--> statement-breakpoint
CREATE INDEX views_by_account ON video_views(account_id);
