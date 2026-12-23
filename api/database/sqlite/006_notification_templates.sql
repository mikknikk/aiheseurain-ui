CREATE TABLE IF NOT EXISTS notification_templates (
    event_type TEXT PRIMARY KEY,
    template TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
