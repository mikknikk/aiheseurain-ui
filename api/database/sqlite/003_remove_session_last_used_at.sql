-- Rebuild the sessions table without the unused last_used_at field.
-- No application data is discarded; session identifiers and validity data are preserved.
CREATE TABLE sessions_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    csrf_token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

INSERT INTO sessions_new (id, user_id, token_hash, csrf_token_hash, created_at, expires_at, revoked_at)
SELECT id, user_id, token_hash, csrf_token_hash, created_at, expires_at, revoked_at
FROM sessions;

DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);
