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

Page access is controlled by the private server file `config/access.php` (`require_login`). The deployment workflow creates this file with `require_login => true` if it does not already exist, so a fresh deployment enables the login gate for pages. `PageAccess` also fails closed (login required) when the file is missing or invalid. Setting `require_login => false` makes pages and the read-only public registries accessible without a session; authenticated write APIs still enforce their own permissions, CSRF checks and authentication. The `valvomo.view` permission exists in the role model, but the current Valvomo page does not use it as a page-level gate.

Future write endpoints (for example, task queue editing) must enforce the relevant permission on the server for each request. They must require an authenticated session, CSRF validation, and the narrow permission required by the operation (for example, `tasks.edit`). The browser may show or hide controls based on `GET /auth/me`, but browser-side checks are only presentation: the API is the security boundary. Successful changes must create an `audit_log` entry. No task-queue write endpoint is implemented yet; its data model and existing GitHub workflow must be reviewed before implementation.

Initial permission expectations:
- `user`: personal Reader sync; no Valvomo write permissions.
- `operator`: reserved for future restricted operational capabilities; currently has `valvomo.view` and `tasks.view`, but not `tasks.edit`.
- `admin`: all current permissions, including `tasks.edit` and `users.manage`.

## Additional implemented endpoints

The following routes are implemented in addition to the core authentication and Reader routes listed above. All routes use the `r` query parameter described in the Routing section.

### Read-only application data
- `GET /v1/tv-broadcasts/topics` and `GET /v1/tv-broadcasts?topic={topic_id}`: TV-broadcast registries.
- `GET /v1/bingo-events/topics` and `GET /v1/bingo-events?topic={topic_id}`: bingo-event registries. A topic without a generated registry returns an empty `not_initialized` response.
- `GET /v1/topics/labels`, `GET /v1/task-types/labels`, `GET /v1/profiles/labels`: display-name maps.
- `GET /v1/publications/index` and `GET /v1/publications/feed&path={relative_path}`: publication feed index and an allow-listed RSS feed.
- `GET /v1/monitor-options`: available topic, task-type and profile identifiers.
- `GET /v1/topics`, `GET /v1/task-types`, `GET /v1/profiles`: instruction documents; `GET /v1/{kind}/{id}` reads an individual instruction document.
- `GET /v1/valvomo/data&name={overview|tasks|topics}`: Valvomo summary data (requires `users.manage`).

### Monitor administration
- `GET /v1/monitors`: monitor registry and edit/queue capability information.
- `POST /v1/monitors`: create a monitor and provision its RSS feed.
- `PUT /v1/monitors/{monitor_id}`: update monitor display name and profiles.
- `PATCH /v1/monitors/{monitor_id}`: update active state.
- `POST /v1/monitors/{monitor_id}/queue-first`: move/add the monitor task to the front of the queue.
- `POST /v1/monitors/{monitor_id}/queue-remove`: remove the monitor's queued task.
- `GET|PUT|POST /v1/{topics|task-types|profiles}/{id}`: read or update instruction Markdown.
- `GET /v1/{topics|task-types|profiles}`: list instruction Markdown files.
- `POST /v1/{topics|task-types|profiles}/labels`: update a display name in the UI repository and synchronize the server-side private copy.

Monitor and instruction writes require `tasks.edit`, an authenticated session and CSRF validation. Monitor definitions are stored in the core Aiheseurain repository; instruction Markdown is stored there as well. Display-name maps are stored in the UI repository.

### Notifications administration
- `GET|POST|PUT /v1/notifications/templates`: read and update notification templates.
- `GET /v1/notifications/webhooks`: list configured webhook destinations (secrets are not returned).
- `GET|POST|DELETE /v1/notifications/rules`: list, create/update and delete notification rules.
- `GET /v1/notifications/messages`: list outgoing and sent message records.
- `GET /v1/notifications/queue`: inspect queued notification events.
- `POST /v1/notifications/messages/retry`: retry a previously sent, failed or test message.
- `POST /v1/notifications/queue/reset`: clear pending, test and failed queue entries and test-notification files.

Notification administration requires `system.manage`, an authenticated session and CSRF validation for writes. Supported rule event types are `publication-created`, `tv-broadcast-created`, `screening-created`, `movie-first-screening`, `screening-cancelled`, `screening-unconfirmed` and `bingo-event-fulfilled`.

### Authentication and account management
- `GET /v1/users`, `POST /v1/users`, `PATCH /v1/users/{id}`, `DELETE /v1/users/{id}`: administrator user management. Deletion deactivates an account; it does not physically delete it.
- `GET /v1/reader/bookmarks`, `GET /v1/reader/bookmark-changes?after={cursor}`, `POST|PUT /v1/reader/bookmarks/{guid}`: bookmark snapshot, incremental changes and updates.

The implementation is authoritative when it differs from older planning documents. The workflow runs PHP syntax checks, database smoke tests, monitor-registry tests and browser accessibility/behavior tests before deployment.

## SQLite compatibility

The initial schema and SQL statements intentionally avoid SQLite features newer than 3.7.17. CI runs PHP syntax checks and schema smoke tests. Before production activation, run the tests against the exact PHP-FPM SQLite library version as well.
