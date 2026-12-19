CREATE TABLE reader_bookmarks (
    user_id INTEGER NOT NULL,
    article_guid TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, article_guid),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE reader_bookmark_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    article_guid TEXT NOT NULL,
    is_bookmarked INTEGER NOT NULL,
    changed_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX reader_bookmark_changes_user_id_id_idx
    ON reader_bookmark_changes(user_id, id);
