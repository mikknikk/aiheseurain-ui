# Aiheseurain API

This directory contains the private PHP 8.3 API source. The public entry point is deployed separately to `/home/aiheseurain/aiheseurain/public/api/index.php`. Application code, database schema, CLI tools and private configuration remain outside the web document root.

## Server directory layout

The deployment uses these paths:

- Private API source: `/home/aiheseurain/aiheseurain/api/`
- Private API configuration: `/home/aiheseurain/aiheseurain/api/config.local.php`
- Public API front controller: `/home/aiheseurain/aiheseurain/public/api/index.php`
- Private data directory: `/home/aiheseurain/aiheseurain/data/`
- SQLite database: `/home/aiheseurain/aiheseurain/data/database.sqlite3`
- Web document root: `/home/aiheseurain/aiheseurain/public/`

Only the front controller is placed under the public document root. The private source and data directories must not be web-accessible.

## Runtime configuration

The PHP application reads its configuration from the server-only file `api/config.local.php`; it does not depend on PHP-FPM environment variables.

Start from `api/config.example.php` and create `/home/aiheseurain/aiheseurain/api/config.local.php` with these values:

```php
<?php
declare(strict_types=1);

return [
    'database_path' => '/home/aiheseurain/aiheseurain/data/database.sqlite3',
    'app_key' => 'REPLACE_WITH_A_RANDOM_SECRET_OF_AT_LEAST_32_CHARACTERS',
    'github_repository' => 'mikknikk/aiheseurain',
    'github_publications_repository' => 'mikknikk/aiheseurain-publications',
    'github_ui_repository' => 'mikknikk/aiheseurain-ui',
    'github_token' => 'REPLACE_WITH_A_FINE_GRAINED_TOKEN',
];
```

Generate the app key with PHP's cryptographically secure random generator, for example:

```sh
php83 -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'
```

Keep the config file out of Git and restrict its permissions (for example, mode 600). The data directory must exist and be writable by the PHP-FPM application user (directory mode 700 is a suitable starting point). The GitHub token must have Contents read and write access to all three configured repositories: `github_repository` (normally `mikknikk/aiheseurain`), `github_publications_repository` (normally `mikknikk/aiheseurain-publications`), and `github_ui_repository` (normally `mikknikk/aiheseurain-ui`). The API uses the UI repository to read and update `private-data/topics.json`, `private-data/task-types.json`, and `private-data/profiles.json` when display names are edited in Valvomo; it also keeps the corresponding server-side private JSON files synchronized. Do not omit the UI repository from this server token. Never expose the token to browser code. Creating a monitor provisions `feeds/monitors/{monitor_id}/feed.xml` and updates `feeds/index.json` in the publications repository before committing the monitor registry. The optional `feed_description` field is stored in the monitor registry and used as the new RSS channel description. Monitor-registry GitHub requests use PHP cURL when available, with HTTPS stream access as a fallback. Ensure the cURL extension is enabled for the PHP-FPM runtime, not only CLI.

## Initial administrator

After the private API source and `config.local.php` have been installed and the API deployment has completed, create the first administrator from the server shell. Set the password as an environment variable rather than a command-line argument:

```sh
export AIHESEURAIN_INITIAL_ADMIN_PASSWORD='use-a-unique-long-password'
export AIHESEURAIN_INITIAL_ADMIN_NAME='Administrator'
php83 /home/aiheseurain/aiheseurain/api/bin/create-admin.php admin
unset AIHESEURAIN_INITIAL_ADMIN_PASSWORD AIHESEURAIN_INITIAL_ADMIN_NAME
```

The command refuses to run if the database already contains a user. It creates the initial schema if needed. Do not run it through the public web server.

## Routing

The public API base is `https://aiheseurain.mikko.click/api/`. Opalstack's managed Nginx does not provide custom rewrite configuration. The front controller therefore accepts a route query parameter. For example, login is `POST /api/?r=%2Fv1%2Fauth%2Flogin`, and the health check is `GET /api/?r=%2Fv1%2Fhealth`. No custom Nginx rewrite is required.

## Deployment and activation

The UI deployment workflow deploys the private API source only after `/home/aiheseurain/aiheseurain/api/config.local.php` exists on the server. It preserves that private configuration and does not copy the SQLite database. It separately deploys `api/public/` to `public/api/`. The workflow does not create the private config or data directory for you.

Before enabling the API:

1. Create `/home/aiheseurain/aiheseurain/api/` and `/home/aiheseurain/aiheseurain/data/` on the server.
2. Create the private `api/config.local.php` with the database path shown above and a newly generated app key.
3. Ensure the PHP-FPM user can read the config and write to the data directory.
4. Push/deploy the repository so the workflow installs the API source and public front controller.
5. Create the first administrator with the CLI command above.
6. Test `https://aiheseurain.mikko.click/api/` and `https://aiheseurain.mikko.click/api/?r=%2Fv1%2Fhealth` over HTTPS.

Do not put the database or private configuration under `public/`.

## Current endpoints

- `GET /api/` and `GET /api/?r=%2Fv1%2Fhealth`: health information.
- `GET /api/?r=%2Fv1%2Fmonitors` (authenticated edit-capability information and monitor registry)
- `POST /api/?r=%2Fv1%2Fmonitors` (requires `tasks.edit`; creates the monitor and provisions its RSS feed)
- `PUT /api/?r=%2Fv1%2Fmonitors%2F{monitor_id}` and `PATCH /api/?r=%2Fv1%2Fmonitors%2F{monitor_id}` (requires `tasks.edit`)
- `GET /api/?r=%2Fv1%2Fscreenings%2Ftopics`: list topics with screening registries.
- `GET /api/?r=%2Fv1%2Fscreenings&topic={topic_id}`: read one public screening registry. Topic IDs are validated; files remain outside the web root and are served read-only.
- `GET /api/?r=%2Fv1%2Fbingo-events%2Ftopics`: list topics with bingo event registries.
- `GET /api/?r=%2Fv1%2Fbingo-events&topic={topic_id}`: read one topic-level registry with independent monitor sections. Files remain outside the web root and are served read-only.
- `POST /api/?r=%2Fv1%2Fauth%2Flogin`
- `POST /api/?r=%2Fv1%2Fauth%2Flogout`
- `POST /api/?r=%2Fv1%2Fauth%2Flogout-all`
- `GET /api/?r=%2Fv1%2Fauth%2Fme`
- `GET /api/?r=%2Fv1%2Fauth%2Fsessions`
- `DELETE /api/?r=%2Fv1%2Fauth%2Fsessions%2F{id}`
- `GET /api/?r=%2Fv1%2Fusers` (administrator)
- `POST /api/?r=%2Fv1%2Fusers` (administrator)
- `PATCH /api/?r=%2Fv1%2Fusers%2F{id}` (administrator)
- `DELETE /api/?r=%2Fv1%2Fusers%2F{id}` (administrator; deactivates)
- `GET /api/?r=%2Fv1%2Freader%2Fstates`
- `GET /api/?r=%2Fv1%2Freader%2Fchanges&after={cursor}`
- `POST` or `PUT /api/?r=%2Fv1%2Freader%2Fstates%2F{guid}`
- `GET /api/?r=%2Fv1%2Freader%2Fbookmarks`
- `GET /api/?r=%2Fv1%2Freader%2Fbookmark-changes&after={cursor}`
- `POST` or `PUT /api/?r=%2Fv1%2Freader%2Fbookmarks%2F{guid}`

Reader read-state sync uses a full state snapshot for a new account/device and then the incremental `/reader/changes?after={cursor}` endpoint. Bookmarks use the corresponding `/reader/bookmarks` snapshot and `/reader/bookmark-changes?after={cursor}` change feed. Each cursor is an increasing change ID; clients persist them per account and continue from them after reconnecting. Bookmarks are stored separately from read-state so changing one never changes the other. The database migration `002_reader_bookmarks.sql` is applied automatically by the API migration runner.

All state-changing authenticated requests require the `X-CSRF-Token` header returned by login or `/auth/me`. Authentication uses a secure, HttpOnly cookie.

## Public Valvomo and permissions

The current Valvomo is public. Its existing static application and read-only archive data are not behind a login screen and do not require a session. The `valvomo.view` permission is reserved for a future case where a specific Valvomo API resource itself needs to be restricted; it is not a gate for the current public page.

Future write endpoints (for example, task queue editing) must enforce the relevant permission on the server for each request. They must require an authenticated session, CSRF validation, and the narrow permission required by the operation (for example, `tasks.edit`). The browser may show or hide controls based on `GET /auth/me`, but browser-side checks are only presentation: the API is the security boundary. Successful changes must create an `audit_log` entry. No task-queue write endpoint is implemented yet; its data model and existing GitHub workflow must be reviewed before implementation.

Initial permission expectations:
- `user`: personal Reader sync; no Valvomo write permissions.
- `operator`: reserved for future restricted operational capabilities; currently has `valvomo.view` and `tasks.view`, but not `tasks.edit`.
- `admin`: all current permissions, including `tasks.edit` and `users.manage`.

## SQLite compatibility

The initial schema and SQL statements intentionally avoid SQLite features newer than 3.7.17. CI runs PHP syntax checks and schema smoke tests. Before production activation, run the tests against the exact PHP-FPM SQLite library version as well.
