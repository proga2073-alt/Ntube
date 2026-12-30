CREATE TABLE accounts (
    id TEXT PRIMARY KEY NOT NULL,
    principal TEXT UNIQUE NOT NULL
);
--> statement-breakpoint
CREATE TABLE videos (
    id TEXT PRIMARY KEY NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    title TEXT NOT NULL,
    channel TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    duration REAL NOT NULL,
    format TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    cover_size INTEGER NOT NULL,
    created INTEGER NOT NULL,
    views INTEGER NOT NULL DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'pending'
);
--> statement-breakpoint
CREATE INDEX video_owner ON videos(owner_id, created);
--> statement-breakpoint
CREATE INDEX public_feed ON videos(state, created);
--> statement-breakpoint
CREATE TABLE comments (
    id TEXT PRIMARY KEY NOT NULL,
    video_id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    created INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX video_comments ON comments(video_id, created);
--> statement-breakpoint
CREATE INDEX comment_rate ON comments(owner_id, created);
--> statement-breakpoint
CREATE TABLE likes (
    video_id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    PRIMARY KEY (video_id, owner_id)
);
