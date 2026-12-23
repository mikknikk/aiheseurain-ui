CREATE TABLE IF NOT EXISTS notification_messages (
 id INTEGER PRIMARY KEY,
 message_key TEXT NOT NULL UNIQUE,
 event_type TEXT NOT NULL,
 channel TEXT NOT NULL,
 topic_id TEXT,
 content TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending',
 queue_ids TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 sent_at TEXT,
 attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notification_messages_status_created
 ON notification_messages(status, created_at DESC);
