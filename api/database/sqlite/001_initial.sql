PRAGMA foreign_keys = ON;

CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_login_at TEXT
);

CREATE TABLE roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL
);

CREATE TABLE permissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL
);

CREATE TABLE user_roles (
    user_id INTEGER NOT NULL,
    role_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, role_id),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE role_permissions (
    role_id INTEGER NOT NULL,
    permission_id INTEGER NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES roles(id),
    FOREIGN KEY (permission_id) REFERENCES permissions(id)
);

CREATE TABLE sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    csrf_token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

CREATE TABLE article_states (
    user_id INTEGER NOT NULL,
    article_guid TEXT NOT NULL,
    is_read INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, article_guid),
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE article_state_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    article_guid TEXT NOT NULL,
    is_read INTEGER NOT NULL,
    changed_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX article_state_changes_user_id_id_idx
    ON article_state_changes(user_id, id);

CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    details_json TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX audit_log_created_at_idx ON audit_log(created_at);

CREATE TABLE login_attempts (
    key_hash TEXT PRIMARY KEY,
    failed_attempts INTEGER NOT NULL,
    window_started_at TEXT NOT NULL,
    locked_until TEXT
);

INSERT INTO roles (name, description) VALUES
    ('user', 'Lukijan henkilökohtaiset toiminnot'),
    ('operator', 'Valvomon käyttö ja rajatut ylläpitotoiminnot'),
    ('admin', 'Kaikki toiminnot ja käyttäjähallinta');

INSERT INTO permissions (name, description) VALUES
    ('reader.read', 'Julkisten julkaisujen lukeminen'),
    ('reader.sync', 'Henkilökohtaisen lukutilan synkronointi'),
    ('valvomo.view', 'Valvomon käyttäminen'),
    ('tasks.view', 'Tehtävien tarkastelu'),
    ('tasks.edit', 'Tehtävien muokkaaminen'),
    ('users.manage', 'Käyttäjien ja roolien hallinta'),
    ('system.manage', 'Järjestelmän asetusten hallinta');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'user' AND p.name IN ('reader.read', 'reader.sync');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'operator' AND p.name IN ('reader.read', 'reader.sync', 'valvomo.view', 'tasks.view');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r, permissions p
WHERE r.name = 'admin';
