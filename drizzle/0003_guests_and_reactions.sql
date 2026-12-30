CREATE TABLE guest_views (
    video_id TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
    guest_hash TEXT NOT NULL,
    PRIMARY KEY (video_id, guest_hash)
) WITHOUT ROWID;
--> statement-breakpoint
ALTER TABLE likes ADD COLUMN disliked INTEGER NOT NULL DEFAULT 0 CHECK (disliked IN (0, 1));
