CREATE TABLE subscriptions (
    channel_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    subscriber_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    PRIMARY KEY (channel_id, subscriber_id),
    CHECK (channel_id <> subscriber_id)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX subscriptions_by_subscriber ON subscriptions(subscriber_id, channel_id);
