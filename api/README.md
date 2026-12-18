# Aiheseurain API

This directory contains the PHP 8.3 API source. The public entry point is in `public/index.php`; application code, database schema and CLI tools must remain outside the web document root.

## Runtime configuration

Configure these environment variables for the PHP-FPM application:

- `AIHESEURAIN_DB_PATH`: absolute path to the SQLite file in a private directory outside `public/`, for example `/home/aiheseurain/aiheseurain-data/database.sqlite3`.
- `AIHESEURAIN_APP_KEY`: a cryptographically random secret of at least 32 characters. Keep it outside Git and never expose it to the browser.

The database directory must exist and be writable by the PHP-FPM application user. Keep the config file, database file and backups outside the public document root. Restrict the data directory and config file permissions (for example, directory mode 700 and config mode 600).

## Initial administrator

After the private API source and `config.local.php` have been installed, create the first administrator from the server shell. Set the password as an environment variable rather than a command-line argument:

```sh
export AIHESEURAIN_INITIAL_ADMIN_PASSWORD='use-a-unique-long-password'
export AIHESEURAIN_INITIAL_ADMIN_NAME='Administrator'
php /home/aiheseurain/aiheseurain/api/bin/create-admin.php admin
unset AIHESEURAIN_INITIAL_ADMIN_PASSWORD AIHESEURAIN_INITIAL_ADMIN_NAME
```

The command refuses to run if the database already contains a user. It creates the initial schema if needed. Do not run it through the public web server.

## Routing

The agreed public API base is `https://aiheseurain.mikko.click/api/`. Opalstack's managed Nginx does not provide custom rewrite configuration. To avoid requiring a custom Nginx stack, the front controller accepts a route query parameter. For example, login is `POST /api/?r=%2Fv1%2Fauth%2Flogin`, and the health check is `GET /api/?r=%2Fv1%2Fhealth`. The API base remains `https://aiheseurain.mikko.click/api/`.

Do not deploy or enable the API until:
1. the private source directory and database directory exist with correct ownership and permissions;
2. `AIHESEURAIN_DB_PATH` and `AIHESEURAIN_APP_KEY` are configured for PHP-FPM;
3. the public `/api/` directory executes its `index.php` front controller; no custom Nginx rewrite is needed;
4. HTTPS is active.

The UI deployment workflow deploys the API only after `/home/aiheseurain/aiheseurain/api/config.local.php` has been created on the server. It preserves that private file and never deploys the SQLite database. Before the first API deployment, create the private configuration file and data directory over SSH. The front controller uses query-based routing, so no custom Nginx rewrite is required.

## Current endpoints

- `GET /api/` and `GET /api/v1/health`: health information.
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/logout-all`
- `GET /api/v1/auth/me`
- `GET /api/v1/auth/sessions`
- `DELETE /api/v1/auth/sessions/{id}`
- `GET /api/v1/users` (administrator)
- `POST /api/v1/users` (administrator)
- `PATCH /api/v1/users/{id}` (administrator)
- `DELETE /api/v1/users/{id}` (administrator; deactivates)
- `GET /api/v1/reader/states`
- `GET /api/v1/reader/changes?after={cursor}`
- `PUT /api/v1/reader/states/{guid}`

All route paths listed below are passed in the `r` query parameter (for example `/api/?r=%2Fv1%2Fauth%2Fme`). All state-changing authenticated requests require the `X-CSRF-Token` header returned by login or `/auth/me`. Authentication uses a secure, HttpOnly cookie.

## SQLite compatibility

The initial schema and SQL statements intentionally avoid SQLite features newer than 3.7.17. CI runs PHP syntax checks and schema smoke tests. Before production activation, run the tests against the exact PHP-FPM SQLite library version as well.
