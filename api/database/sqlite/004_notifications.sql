CREATE TABLE IF NOT EXISTS notification_seen (event_key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS notification_state (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notification_rules (
 id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,
 event_type TEXT NOT NULL, topic_id TEXT, channel TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notification_queue (
 id INTEGER PRIMARY KEY, event_key TEXT NOT NULL, channel TEXT NOT NULL,
 payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
 attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(event_key, channel)
);
