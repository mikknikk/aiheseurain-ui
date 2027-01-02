<?php
declare(strict_types=1);

ini_set('display_errors', '0');
set_exception_handler(static function (Throwable $error): void {
    error_log('Aiheseurain API error: ' . $error->getMessage());
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo '{"error":"internal_server_error"}';
});

require_once dirname(__DIR__, 2) . '/api/app/bootstrap.php';
require_once dirname(__DIR__, 2) . '/api/app/PageAccess.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function nowUtc(): string
{
    return gmdate('Y-m-d H:i:s');
}

function audit(PDO $pdo, ?int $actorId, string $action, string $targetType, ?string $targetId = null, array $details = []): void
{
    $statement = $pdo->prepare(
        'INSERT INTO audit_log (actor_user_id, action, target_type, target_id, details_json, created_at)
         VALUES (:actor, :action, :target_type, :target_id, :details, :created_at)'
    );
    $statement->execute([
        ':actor' => $actorId,
        ':action' => $action,
        ':target_type' => $targetType,
        ':target_id' => $targetId,
        ':details' => $details ? json_encode($details, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null,
        ':created_at' => nowUtc(),
    ]);
}

function requireUser(PDO $pdo, string $permission = 'reader.sync'): array
{
    return Security::requirePermission($pdo, $permission);
}

function requireWriteCsrf(array $user): void
{
    Security::requireCsrf($user);
}

function roleIds(PDO $pdo, array $names): array
{
    if (!$names) {
        Response::json(['error' => 'at_least_one_role_required'], 422);
    }
    $allowed = ['user', 'operator', 'admin'];
    foreach ($names as $name) {
        if (!is_string($name) || !in_array($name, $allowed, true)) {
            Response::json(['error' => 'invalid_role'], 422);
        }
    }
    $names = array_values(array_unique($names));
    $placeholders = implode(',', array_fill(0, count($names), '?'));
    $statement = $pdo->prepare('SELECT id, name FROM roles WHERE name IN (' . $placeholders . ')');
    $statement->execute($names);
    $rows = $statement->fetchAll();
    if (count($rows) !== count($names)) {
        Response::json(['error' => 'invalid_role'], 422);
    }
    return $rows;
}

function isLastActiveAdmin(PDO $pdo, int $userId): bool
{
    $target = $pdo->prepare(
        "SELECT COUNT(*) FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.id = :id AND u.is_active = 1 AND r.name = 'admin'"
    );
    $target->execute([':id' => $userId]);
    if ((int) $target->fetchColumn() === 0) {
        return false;
    }

    $others = $pdo->prepare(
        "SELECT COUNT(*) FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.is_active = 1 AND r.name = 'admin' AND u.id <> :id"
    );
    $others->execute([':id' => $userId]);
    return (int) $others->fetchColumn() === 0;
}

function updateLoginFailure(PDO $pdo, string $keyHash): void
{
    $now = time();
    $windowStart = gmdate('Y-m-d H:i:s', $now - 900);
    $lockedUntil = gmdate('Y-m-d H:i:s', $now + 900);

    $statement = $pdo->prepare('SELECT failed_attempts, window_started_at FROM login_attempts WHERE key_hash = :key');
    $statement->execute([':key' => $keyHash]);
    $row = $statement->fetch();

    if (!$row || $row['window_started_at'] < $windowStart) {
        $delete = $pdo->prepare('DELETE FROM login_attempts WHERE key_hash = :key');
        $delete->execute([':key' => $keyHash]);
        $insert = $pdo->prepare(
            'INSERT INTO login_attempts (key_hash, failed_attempts, window_started_at, locked_until)
             VALUES (:key, 1, :started, NULL)'
        );
        $insert->execute([':key' => $keyHash, ':started' => nowUtc()]);
        return;
    }

    $count = (int) $row['failed_attempts'] + 1;
    $update = $pdo->prepare(
        'UPDATE login_attempts SET failed_attempts = :count, locked_until = :locked WHERE key_hash = :key'
    );
    $update->execute([
        ':count' => $count,
        ':locked' => $count >= 5 ? $lockedUntil : null,
        ':key' => $keyHash,
    ]);
}

function loginKeyHash(string $username): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
    return hash_hmac('sha256', strtolower(trim($username)) . '|' . $ip, Security::appKey());
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$apiPrefix = '/api';
if (strpos($uriPath, $apiPrefix) === 0) {
    $route = substr($uriPath, strlen($apiPrefix));
} else {
    $route = $uriPath;
}
$queryRoute = $_GET['r'] ?? '';
if (is_string($queryRoute) && $queryRoute !== '') {
    $route = $queryRoute;
}
$route = '/' . trim($route, '/');
if ($route === '/') {
    Response::json([
        'service' => 'Aiheseurain API',
        'version' => 1,
        'status' => 'ok',
    ]);
}

if ($method === 'GET' && $route === '/v1/health') {
    Response::json(['status' => 'ok']);
}

/* Authentication */
if ($method === 'POST' && $route === '/v1/auth/login') {
    $body = Response::body();
    $username = trim((string) ($body['username'] ?? ''));
    $password = (string) ($body['password'] ?? '');
    if ($username === '' || $password === '' || strlen($username) > 100 || strlen($password) > 1024) {
        Response::json(['error' => 'invalid_credentials'], 401);
    }

    $keyHash = loginKeyHash($username);
    $attempt = $pdo->prepare('SELECT locked_until FROM login_attempts WHERE key_hash = :key');
    $attempt->execute([':key' => $keyHash]);
    $lockedUntil = $attempt->fetchColumn();
    if ($lockedUntil && $lockedUntil > nowUtc()) {
        header('Retry-After: 900');
        Response::json(['error' => 'login_temporarily_unavailable'], 429);
    }

    $statement = $pdo->prepare(
        'SELECT id, username, display_name, password_hash, is_active FROM users WHERE username = :username LIMIT 1'
    );
    $statement->execute([':username' => $username]);
    $account = $statement->fetch();
    $dummyHash = '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.';
    $validPassword = password_verify($password, $account ? $account['password_hash'] : $dummyHash);

    if (!$account || (int) $account['is_active'] !== 1 || !$validPassword) {
        updateLoginFailure($pdo, $keyHash);
        Response::json(['error' => 'invalid_credentials'], 401);
    }

    $pdo->prepare('DELETE FROM login_attempts WHERE key_hash = :key')->execute([':key' => $keyHash]);
    if (password_needs_rehash($account['password_hash'], Security::passwordAlgorithm())) {
        $rehash = password_hash($password, Security::passwordAlgorithm());
        $pdo->prepare('UPDATE users SET password_hash = :hash, updated_at = :now WHERE id = :id')
            ->execute([':hash' => $rehash, ':now' => nowUtc(), ':id' => $account['id']]);
    }
    $pdo->prepare('UPDATE users SET last_login_at = :now WHERE id = :id')
        ->execute([':now' => nowUtc(), ':id' => $account['id']]);

    $session = Security::issueSession($pdo, (int) $account['id']);
    Response::json([
        'user' => [
            'id' => (int) $account['id'],
            'username' => $account['username'],
            'display_name' => $account['display_name'],
        ],
        'csrf_token' => $session['csrf_token'],
    ]);
}

if ($method === 'GET' && $route === '/v1/auth/me') {
    $user = Security::current($pdo);
    if (!$user) {
        Response::json(['error' => 'authentication_required'], 401);
    }
    $permissions = $pdo->prepare(
        'SELECT DISTINCT p.name FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN user_roles ur ON ur.role_id = rp.role_id
         WHERE ur.user_id = :user_id ORDER BY p.name'
    );
    $permissions->execute([':user_id' => $user['user_id']]);
    Response::json([
        'user' => [
            'id' => (int) $user['user_id'],
            'username' => $user['username'],
            'display_name' => $user['display_name'],
            'roles' => $user['roles'],
            'permissions' => array_column($permissions->fetchAll(), 'name'),
        ],
        'csrf_token' => $user['csrf_token'],
    ]);
}

if ($method === 'POST' && $route === '/v1/auth/logout') {
    $user = Security::current($pdo);
    if (!$user) {
        Security::clearCookie();
        Response::json(['status' => 'ok']);
    }
    requireWriteCsrf($user);
    Security::closeCurrent($pdo, $user);
    Response::json(['status' => 'ok']);
}

if ($method === 'POST' && $route === '/v1/auth/logout-all') {
    $user = requireUser($pdo, 'reader.sync');
    requireWriteCsrf($user);
    Security::closeAll($pdo, (int) $user['user_id']);
    Response::json(['status' => 'ok']);
}

if ($method === 'GET' && $route === '/v1/auth/sessions') {
    $user = requireUser($pdo, 'reader.sync');
    $statement = $pdo->prepare(
        'SELECT id, created_at, expires_at
         FROM sessions WHERE user_id = :user_id AND revoked_at IS NULL AND expires_at > :now
         ORDER BY created_at DESC'
    );
    $statement->execute([':user_id' => $user['user_id'], ':now' => nowUtc()]);
    Response::json(['sessions' => $statement->fetchAll(), 'current_session_id' => (int) $user['session_id']]);
}

if ($method === 'DELETE' && preg_match('#^/v1/auth/sessions/(\d+)$#', $route, $matches)) {
    $user = requireUser($pdo, 'reader.sync');
    requireWriteCsrf($user);
    $statement = $pdo->prepare(
        'UPDATE sessions SET revoked_at = :now
         WHERE id = :id AND user_id = :user_id AND revoked_at IS NULL'
    );
    $statement->execute([
        ':now' => nowUtc(),
        ':id' => (int) $matches[1],
        ':user_id' => $user['user_id'],
    ]);
    if ((int) $matches[1] === (int) $user['session_id']) {
        Security::clearCookie();
    }
    Response::json(['status' => 'ok']);
}

/* User administration */
if ($method === 'GET' && $route === '/v1/users') {
    requireUser($pdo, 'users.manage');
    $rows = $pdo->query(
        'SELECT u.id, u.username, u.email, u.display_name, u.is_active, u.created_at, u.last_login_at
         FROM users u ORDER BY u.username'
    )->fetchAll();
    foreach ($rows as &$row) {
        $roles = $pdo->prepare(
            'SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = :id'
        );
        $roles->execute([':id' => $row['id']]);
        $row['roles'] = array_column($roles->fetchAll(), 'name');
    }
    unset($row);
    Response::json(['users' => $rows]);
}

if ($method === 'POST' && $route === '/v1/users') {
    $actor = requireUser($pdo, 'users.manage');
    requireWriteCsrf($actor);
    $body = Response::body();
    $username = trim((string) ($body['username'] ?? ''));
    $password = (string) ($body['password'] ?? '');
    $displayName = trim((string) ($body['display_name'] ?? ''));
    $roles = $body['roles'] ?? ['user'];
    if (!preg_match('/^[a-zA-Z0-9._-]{3,100}$/', $username) || strlen($password) < 12 || strlen($password) > 1024 || $displayName === '' || strlen($displayName) > 160 || !is_array($roles)) {
        Response::json(['error' => 'invalid_user_data'], 422);
    }
    $roleRows = roleIds($pdo, $roles);
    try {
        $pdo->beginTransaction();
        $insert = $pdo->prepare(
            'INSERT INTO users (username, email, password_hash, display_name, is_active, created_at, updated_at)
             VALUES (:username, :email, :password_hash, :display_name, 1, :created_at, :updated_at)'
        );
        $insert->execute([
            ':username' => $username,
            ':email' => isset($body['email']) ? trim((string) $body['email']) : null,
            ':password_hash' => password_hash($password, Security::passwordAlgorithm()),
            ':display_name' => $displayName,
            ':created_at' => nowUtc(),
            ':updated_at' => nowUtc(),
        ]);
        $newId = (int) $pdo->lastInsertId();
        $assign = $pdo->prepare('INSERT INTO user_roles (user_id, role_id) VALUES (:user_id, :role_id)');
        foreach ($roleRows as $role) {
            $assign->execute([':user_id' => $newId, ':role_id' => $role['id']]);
        }
        audit($pdo, (int) $actor['user_id'], 'user.created', 'user', (string) $newId, ['roles' => $roles]);
        $pdo->commit();
        Response::json(['id' => $newId], 201);
    } catch (PDOException $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if (strpos($error->getMessage(), 'UNIQUE constraint failed: users.username') !== false) {
            Response::json(['error' => 'username_already_exists'], 409);
        }
        throw $error;
    }
}

if ($method === 'PATCH' && preg_match('#^/v1/users/(\d+)$#', $route, $matches)) {
    $actor = requireUser($pdo, 'users.manage');
    requireWriteCsrf($actor);
    $targetId = (int) $matches[1];
    $body = Response::body();
    $target = $pdo->prepare('SELECT id, is_active FROM users WHERE id = :id');
    $target->execute([':id' => $targetId]);
    $existing = $target->fetch();
    if (!$existing) {
        Response::json(['error' => 'user_not_found'], 404);
    }

    if (array_key_exists('is_active', $body) && !is_bool($body['is_active'])) {
        Response::json(['error' => 'is_active_must_be_boolean'], 422);
    }
    $newActive = array_key_exists('is_active', $body) ? $body['is_active'] : ((int) $existing['is_active'] === 1);
    $roleRows = null;
    if (array_key_exists('roles', $body)) {
        if (!is_array($body['roles'])) {
            Response::json(['error' => 'invalid_roles'], 422);
        }
        $roleRows = roleIds($pdo, $body['roles']);
    }
    $newRoles = $roleRows ? array_column($roleRows, 'name') : [];
    if ((int) $existing['is_active'] === 1 && (!$newActive || ($roleRows !== null && !in_array('admin', $newRoles, true)))) {
        if (isLastActiveAdmin($pdo, $targetId)) {
            Response::json(['error' => 'cannot_remove_last_active_admin'], 409);
        }
    }

    $displayName = array_key_exists('display_name', $body) ? trim((string) $body['display_name']) : null;
    if ($displayName !== null && ($displayName === '' || strlen($displayName) > 160)) {
        Response::json(['error' => 'invalid_display_name'], 422);
    }

    $pdo->beginTransaction();
    try {
        $update = $pdo->prepare(
            'UPDATE users SET is_active = :active, display_name = COALESCE(:display_name, display_name), updated_at = :now WHERE id = :id'
        );
        $update->execute([
            ':active' => $newActive ? 1 : 0,
            ':display_name' => $displayName,
            ':now' => nowUtc(),
            ':id' => $targetId,
        ]);
        if ($roleRows !== null) {
            $pdo->prepare('DELETE FROM user_roles WHERE user_id = :id')->execute([':id' => $targetId]);
            $assign = $pdo->prepare('INSERT INTO user_roles (user_id, role_id) VALUES (:user_id, :role_id)');
            foreach ($roleRows as $role) {
                $assign->execute([':user_id' => $targetId, ':role_id' => $role['id']]);
            }
        }
        if (!$newActive) {
            $pdo->prepare('UPDATE sessions SET revoked_at = :now WHERE user_id = :id AND revoked_at IS NULL')
                ->execute([':now' => nowUtc(), ':id' => $targetId]);
        }
        audit($pdo, (int) $actor['user_id'], 'user.updated', 'user', (string) $targetId, [
            'is_active' => $newActive,
            'roles' => $roleRows === null ? null : $newRoles,
        ]);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
    Response::json(['status' => 'ok']);
}

if ($method === 'DELETE' && preg_match('#^/v1/users/(\d+)$#', $route, $matches)) {
    $actor = requireUser($pdo, 'users.manage');
    requireWriteCsrf($actor);
    $targetId = (int) $matches[1];
    if ((int) $actor['user_id'] === $targetId) {
        Response::json(['error' => 'cannot_deactivate_current_admin'], 409);
    }
    $target = $pdo->prepare('SELECT id, is_active FROM users WHERE id = :id');
    $target->execute([':id' => $targetId]);
    $existing = $target->fetch();
    if (!$existing) {
        Response::json(['error' => 'user_not_found'], 404);
    }
    if ((int) $existing['is_active'] === 1 && isLastActiveAdmin($pdo, $targetId)) {
        Response::json(['error' => 'cannot_remove_last_active_admin'], 409);
    }
    $pdo->prepare('UPDATE users SET is_active = 0, updated_at = :now WHERE id = :id')
        ->execute([':now' => nowUtc(), ':id' => $targetId]);
    $pdo->prepare('UPDATE sessions SET revoked_at = :now WHERE user_id = :id AND revoked_at IS NULL')
        ->execute([':now' => nowUtc(), ':id' => $targetId]);
    audit($pdo, (int) $actor['user_id'], 'user.deactivated', 'user', (string) $targetId);
    Response::json(['status' => 'ok']);
}

/* Reader sync */
if ($method === 'GET' && $route === '/v1/reader/states') {
    $user = requireUser($pdo, 'reader.sync');
    $pdo->beginTransaction();
    try {
        $statement = $pdo->prepare(
            'SELECT article_guid, is_read, updated_at FROM article_states WHERE user_id = :user_id'
        );
        $statement->execute([':user_id' => $user['user_id']]);
        $states = $statement->fetchAll();
        $cursorStatement = $pdo->prepare(
            'SELECT COALESCE(MAX(id), 0) FROM article_state_changes WHERE user_id = :user_id'
        );
        $cursorStatement->execute([':user_id' => $user['user_id']]);
        $cursor = (int) $cursorStatement->fetchColumn();
        $pdo->commit();
        Response::json(['states' => $states, 'cursor' => $cursor]);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
}

if ($method === 'GET' && $route === '/v1/reader/changes') {
    $user = requireUser($pdo, 'reader.sync');
    $after = filter_input(INPUT_GET, 'after', FILTER_VALIDATE_INT);
    $after = $after === false || $after === null ? 0 : max(0, $after);
    $pdo->beginTransaction();
    try {
        $statement = $pdo->prepare(
            'SELECT id, article_guid, is_read, changed_at
             FROM article_state_changes WHERE user_id = :user_id AND id > :after
             ORDER BY id ASC LIMIT 1000'
        );
        $statement->execute([':user_id' => $user['user_id'], ':after' => $after]);
        $changes = $statement->fetchAll();
        if (count($changes) === 1000) {
            $lastChange = $changes[count($changes) - 1];
            $cursor = (int) $lastChange['id'];
        } else {
            $cursorStatement = $pdo->prepare(
                'SELECT COALESCE(MAX(id), 0) FROM article_state_changes WHERE user_id = :user_id'
            );
            $cursorStatement->execute([':user_id' => $user['user_id']]);
            $cursor = (int) $cursorStatement->fetchColumn();
        }
        $pdo->commit();
        Response::json(['changes' => $changes, 'cursor' => $cursor]);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
}

/* Reader bookmarks */
if ($method === 'GET' && $route === '/v1/reader/bookmarks') {
    $user = requireUser($pdo, 'reader.sync');
    $pdo->beginTransaction();
    try {
        $statement = $pdo->prepare(
            'SELECT article_guid, updated_at FROM reader_bookmarks WHERE user_id = :user_id'
        );
        $statement->execute([':user_id' => $user['user_id']]);
        $bookmarks = $statement->fetchAll();
        $cursorStatement = $pdo->prepare(
            'SELECT COALESCE(MAX(id), 0) FROM reader_bookmark_changes WHERE user_id = :user_id'
        );
        $cursorStatement->execute([':user_id' => $user['user_id']]);
        $cursor = (int) $cursorStatement->fetchColumn();
        $pdo->commit();
        Response::json(['bookmarks' => $bookmarks, 'cursor' => $cursor]);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
}

if ($method === 'GET' && $route === '/v1/reader/bookmark-changes') {
    $user = requireUser($pdo, 'reader.sync');
    $after = filter_input(INPUT_GET, 'after', FILTER_VALIDATE_INT);
    $after = $after === false || $after === null ? 0 : max(0, $after);
    $pdo->beginTransaction();
    try {
        $statement = $pdo->prepare(
            'SELECT id, article_guid, is_bookmarked, changed_at
             FROM reader_bookmark_changes WHERE user_id = :user_id AND id > :after
             ORDER BY id ASC LIMIT 1000'
        );
        $statement->execute([':user_id' => $user['user_id'], ':after' => $after]);
        $changes = $statement->fetchAll();
        if (count($changes) === 1000) {
            $cursor = (int) $changes[count($changes) - 1]['id'];
        } else {
            $cursorStatement = $pdo->prepare(
                'SELECT COALESCE(MAX(id), 0) FROM reader_bookmark_changes WHERE user_id = :user_id'
            );
            $cursorStatement->execute([':user_id' => $user['user_id']]);
            $cursor = (int) $cursorStatement->fetchColumn();
        }
        $pdo->commit();
        Response::json(['changes' => $changes, 'cursor' => $cursor]);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $error;
    }
}

if (in_array($method, ['POST', 'PUT'], true) && preg_match('#^/v1/reader/bookmarks/(.{1,512})$#', $route, $matches)) {
    $user = requireUser($pdo, 'reader.sync');
    requireWriteCsrf($user);
    $body = Response::body();
    if (!array_key_exists('is_bookmarked', $body) || !is_bool($body['is_bookmarked'])) {
        Response::json(['error' => 'is_bookmarked_must_be_boolean'], 422);
    }
    $guid = $matches[1];
    $isBookmarked = $body['is_bookmarked'] ? 1 : 0;
    $now = nowUtc();
    // Acquire the SQLite write reservation before reading current state.
    // Use SQL COMMIT/ROLLBACK with BEGIN IMMEDIATE: PDO::commit() only
    // reliably tracks transactions started through PDO::beginTransaction().
    $transactionStarted = false;
    try {
        $pdo->exec('BEGIN IMMEDIATE');
        $transactionStarted = true;
        $find = $pdo->prepare(
            'SELECT 1 FROM reader_bookmarks WHERE user_id = :user_id AND article_guid = :guid'
        );
        $find->execute([':user_id' => $user['user_id'], ':guid' => $guid]);
        $exists = $find->fetchColumn() !== false;
        if ($exists === (bool) $isBookmarked) {
            $pdo->exec('COMMIT');
            $transactionStarted = false;
            Response::json(['status' => 'unchanged']);
        }
        if ($isBookmarked) {
            $insert = $pdo->prepare(
                'INSERT INTO reader_bookmarks (user_id, article_guid, created_at, updated_at)
                 VALUES (:user_id, :guid, :created_at, :updated_at)'
            );
            $insert->execute([
                ':user_id' => $user['user_id'], ':guid' => $guid,
                ':created_at' => $now, ':updated_at' => $now,
            ]);
        } else {
            $delete = $pdo->prepare(
                'DELETE FROM reader_bookmarks WHERE user_id = :user_id AND article_guid = :guid'
            );
            $delete->execute([':user_id' => $user['user_id'], ':guid' => $guid]);
        }
        $change = $pdo->prepare(
            'INSERT INTO reader_bookmark_changes (user_id, article_guid, is_bookmarked, changed_at)
             VALUES (:user_id, :guid, :is_bookmarked, :changed_at)'
        );
        $change->execute([
            ':user_id' => $user['user_id'], ':guid' => $guid,
            ':is_bookmarked' => $isBookmarked, ':changed_at' => $now,
        ]);
        $changeId = (int) $pdo->lastInsertId();
        $pdo->exec('COMMIT');
        $transactionStarted = false;
        Response::json(['status' => 'ok', 'change_id' => $changeId]);
    } catch (Throwable $error) {
        if ($transactionStarted) {
            try { $pdo->exec('ROLLBACK'); } catch (Throwable $rollbackError) {}
        }
        throw $error;
    }
}

if (in_array($method, ['POST', 'PUT'], true) && preg_match('#^/v1/reader/states/(.{1,512})$#', $route, $matches)) {
    $user = requireUser($pdo, 'reader.sync');
    requireWriteCsrf($user);
    $body = Response::body();
    if (!array_key_exists('is_read', $body) || !is_bool($body['is_read'])) {
        Response::json(['error' => 'is_read_must_be_boolean'], 422);
    }
    $guid = $matches[1];
    $isRead = $body['is_read'] ? 1 : 0;
    $now = nowUtc();

    $pdo->beginTransaction();
    try {
        $update = $pdo->prepare(
            'UPDATE article_states SET is_read = :is_read, updated_at = :updated_at
             WHERE user_id = :user_id AND article_guid = :guid AND is_read <> :is_read'
        );
        $update->execute([
            ':is_read' => $isRead,
            ':updated_at' => $now,
            ':user_id' => $user['user_id'],
            ':guid' => $guid,
        ]);

        if ($update->rowCount() === 0) {
            $find = $pdo->prepare(
                'SELECT is_read FROM article_states WHERE user_id = :user_id AND article_guid = :guid'
            );
            $find->execute([':user_id' => $user['user_id'], ':guid' => $guid]);
            $current = $find->fetchColumn();

            if ($current !== false && (int) $current === $isRead) {
                $pdo->commit();
                Response::json(['status' => 'unchanged']);
            }

            if ($current === false) {
                $insert = $pdo->prepare(
                    'INSERT INTO article_states (user_id, article_guid, is_read, updated_at)
                     VALUES (:user_id, :guid, :is_read, :updated_at)'
                );
                $insert->execute([
                    ':user_id' => $user['user_id'],
                    ':guid' => $guid,
                    ':is_read' => $isRead,
                    ':updated_at' => $now,
                ]);
            }
        }

        $change = $pdo->prepare(
            'INSERT INTO article_state_changes (user_id, article_guid, is_read, changed_at)
             VALUES (:user_id, :guid, :is_read, :changed_at)'
        );
        $change->execute([
            ':user_id' => $user['user_id'],
            ':guid' => $guid,
            ':is_read' => $isRead,
            ':changed_at' => $now,
        ]);
        $changeId = (int) $pdo->lastInsertId();
        $pdo->commit();
        Response::json(['status' => 'ok', 'change_id' => $changeId]);
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $error;
    }
}

/* Public, read-only screening registry. Files remain outside the web root. */
function screeningRegistryRoot(): string
{
    $databasePath = AppConfig::values()['database_path'];
    return dirname(dirname($databasePath)) . '/data-repository';
}

if ($method === 'GET' && $route === '/v1/screenings/topics') {
    PageAccess::requireReaderData($pdo);
    $root = realpath(screeningRegistryRoot());
    $topics = [];
    if ($root !== false && is_dir($root)) {
        foreach (scandir($root) ?: [] as $topicId) {
            if (!preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
                continue;
            }
            $file = $root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'screenings.json';
            if (!is_file($file)) {
                continue;
            }
            $topics[] = ['topic_id' => $topicId];
        }
    }
    usort($topics, static fn(array $a, array $b): int => strcasecmp($a['topic_id'], $b['topic_id']));
    Response::json(['topics' => $topics]);
}

if ($method === 'GET' && $route === '/v1/screenings') {
    PageAccess::requireReaderData($pdo);
    $topicId = $_GET['topic'] ?? '';
    if (!is_string($topicId) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
        Response::json(['error' => 'invalid_topic'], 400);
    }
    $root = realpath(screeningRegistryRoot());
    if ($root === false || !is_dir($root)) {
        Response::json(['error' => 'screening_data_unavailable'], 503);
    }
    $file = realpath($root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'screenings.json');
    if ($file === false || strpos($file, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
        Response::json(['error' => 'screening_data_not_found'], 404);
    }
    $raw = file_get_contents($file);
    $registry = $raw === false ? null : json_decode($raw, true);
    if (!is_array($registry) || ($registry['schema_version'] ?? null) !== '2.0' || ($registry['topic_id'] ?? null) !== $topicId) {
        Response::json(['error' => 'invalid_screening_data'], 500);
    }
    $registry['generated_at'] = gmdate('c', (int) filemtime($file));
    Response::json($registry);
}

/* Public, read-only screening registry. Files remain outside the web root. */
function tvRegistryRoot(): string
{
    $databasePath = AppConfig::values()['database_path'];
    return dirname(dirname($databasePath)) . '/data-repository';
}

if ($method === 'GET' && $route === '/v1/tv-broadcasts/topics') {
    PageAccess::requireReaderData($pdo);
    $root = realpath(tvRegistryRoot());
    $topics = [];
    if ($root !== false && is_dir($root)) {
        foreach (scandir($root) ?: [] as $topicId) {
            if (!preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
                continue;
            }
            $file = $root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'tv-broadcasts.json';
            if (!is_file($file)) {
                continue;
            }
            $topics[] = ['topic_id' => $topicId];
        }
    }
    usort($topics, static fn(array $a, array $b): int => strcasecmp($a['topic_id'], $b['topic_id']));
    Response::json(['topics' => $topics]);
}

if ($method === 'GET' && $route === '/v1/tv-broadcasts') {
    PageAccess::requireReaderData($pdo);
    $topicId = $_GET['topic'] ?? '';
    if (!is_string($topicId) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
        Response::json(['error' => 'invalid_topic'], 400);
    }
    $root = realpath(tvRegistryRoot());
    if ($root === false || !is_dir($root)) {
        Response::json(['error' => 'tv_data_unavailable'], 503);
    }
    $file = realpath($root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'tv-broadcasts.json');
    if ($file === false || strpos($file, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
        Response::json(['error' => 'tv_data_not_found'], 404);
    }
    $raw = file_get_contents($file);
    $registry = $raw === false ? null : json_decode($raw, true);
    if (!is_array($registry) || ($registry['schema_version'] ?? null) !== '2.0' || ($registry['topic_id'] ?? null) !== $topicId) {
        Response::json(['error' => 'invalid_tv_data'], 500);
    }
    $registry['generated_at'] = gmdate('c', (int) filemtime($file));
    Response::json($registry);
}

/* Public, read-only bingo event registry. Files remain outside the web root. */
function bingoRegistryRoot(): string
{
    $databasePath = AppConfig::values()['database_path'];
    return dirname(dirname($databasePath)) . '/data-repository';
}

if ($method === 'GET' && $route === '/v1/bingo-events/topics') {
    PageAccess::requireReaderData($pdo);
    $root = realpath(bingoRegistryRoot());
    $topics = [];
    if ($root !== false && is_dir($root)) {
        foreach (scandir($root) ?: [] as $topicId) {
            if (!preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
                continue;
            }
            $file = $root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'bingo-events.json';
            if (!is_file($file)) {
                continue;
            }
            $topics[] = ['topic_id' => $topicId];
        }
    }
    usort($topics, static fn(array $a, array $b): int => strcasecmp($a['topic_id'], $b['topic_id']));
    Response::json(['topics' => $topics]);
}

if ($method === 'GET' && $route === '/v1/bingo-events') {
    PageAccess::requireReaderData($pdo);
    $topicId = $_GET['topic'] ?? '';
    if (!is_string($topicId) || !preg_match('/^[a-zA-Z0-9_-]{1,100}$/D', $topicId)) {
        Response::json(['error' => 'invalid_topic'], 400);
    }
    $root = realpath(bingoRegistryRoot());
    if ($root === false || !is_dir($root)) {
        Response::json(['error' => 'bingo_data_unavailable'], 503);
    }
    $file = realpath($root . DIRECTORY_SEPARATOR . $topicId . DIRECTORY_SEPARATOR . 'bingo-events.json');
    if ($file === false || strpos($file, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
        // A bingo registry is created by the first completed monitor run.
        // An empty registry is a normal initial state, not an API error.
        Response::json([
            'schema_version' => '1.0',
            'topic_id' => $topicId,
            'status' => 'not_initialized',
            'generated_at' => null,
            'monitors' => (object) [],
        ]);
    }
    $raw = file_get_contents($file);
    $registry = $raw === false ? null : json_decode($raw, true);
    if (!is_array($registry) || !in_array(($registry['schema_version'] ?? null), ['1.0', '1.1'], true)
        || ($registry['topic_id'] ?? null) !== $topicId || !is_array($registry['monitors'] ?? null)) {
        Response::json(['error' => 'invalid_bingo_data'], 500);
    }
    $registry['generated_at'] = gmdate('c', (int) filemtime($file));
    Response::json($registry);
}


/* Private read-only application data. */
function privateApplicationRoot(): string
{
    $databasePath = AppConfig::values()['database_path'];
    return dirname(dirname($databasePath));
}

function privateJsonResponse(string $file, string $errorCode): void
{
    $root = realpath(privateApplicationRoot() . '/private');
    $path = $root === false ? false : realpath($root . '/' . $file);
    if ($root === false || $path === false || strpos($path, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($path)) {
        Response::json(['error' => $errorCode], 503);
    }
    $raw = file_get_contents($path);
    $value = $raw === false ? null : json_decode($raw, true);
    if (!is_array($value)) Response::json(['error' => $errorCode], 500);
    Response::json($value);
}

// Finnish display names for task types and profiles use private JSON maps.
function saveInstructionLabels(PDO $pdo, string $kind, array $body): void
{
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $idField = $kind === 'task-types' ? 'task_type_id' : 'profile_id';
    $id = $body[$idField] ?? null;
    $name = $body['name'] ?? null;
    if (!is_string($id) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $id)
        || strlen($id) > 100 || !is_string($name) || trim($name) === '' || strlen($name) > 200) {
        Response::json(['error' => 'invalid_instruction_label'], 422);
    }
    $path = privateApplicationRoot() . '/private/' . $kind . '.json';
    $handle = fopen($path, 'c+');
    if ($handle === false) Response::json(['error' => 'instruction_labels_unavailable'], 503);
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('Cannot lock instruction labels');
        $raw = stream_get_contents($handle);
        $labels = $raw === '' ? [] : json_decode((string) $raw, true);
        if (!is_array($labels)) Response::json(['error' => 'instruction_labels_invalid'], 500);
        $labels[$id] = trim($name);
        $json = json_encode((object) $labels, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) throw new RuntimeException('Cannot encode instruction labels');
        rewind($handle);
        if (fwrite($handle, $json . "\n") === false || !ftruncate($handle, strlen($json . "\n"))) {
            throw new RuntimeException('Cannot write instruction labels');
        }
        fflush($handle);
        flock($handle, LOCK_UN);
    } finally { fclose($handle); }
    audit($pdo, (int) $actor['user_id'], 'instruction.label.update', $kind, $id);
    Response::json([$idField => $id, 'name' => trim($name)]);
}
foreach (['task-types', 'profiles'] as $labelKind) {
    $labelRoute = '/v1/' . $labelKind . '/labels';
    if ($method === 'GET' && $route === $labelRoute) {
        PageAccess::requireReaderData($pdo);
        privateJsonResponse($labelKind . '.json', 'instruction_labels_unavailable');
    }
    if ($method === 'POST' && $route === $labelRoute) {
        saveInstructionLabels($pdo, $labelKind, Response::body());
    }
}
// Finnish topic names are stored as a JSON object outside the public directory.
if ($method === 'POST' && $route === '/v1/topics/labels') {
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $body = Response::body();
    $id = $body['topic_id'] ?? null;
    $name = $body['name'] ?? null;
    if (!is_string($id) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $id)
        || strlen($id) > 100 || !is_string($name) || trim($name) === '' || strlen($name) > 200) {
        Response::json(['error' => 'invalid_topic_label'], 422);
    }
    $path = privateApplicationRoot() . '/private/topics.json';
    $handle = fopen($path, 'r+');
    if ($handle === false) Response::json(['error' => 'topic_labels_unavailable'], 503);
    try {
        if (!flock($handle, LOCK_EX)) throw new RuntimeException('Cannot lock topic labels');
        $labels = json_decode(stream_get_contents($handle), true);
        if (!is_array($labels)) {
            flock($handle, LOCK_UN);
            fclose($handle);
            Response::json(['error' => 'topic_label_not_found'], 404);
        }
        $labels[$id] = trim($name);
        $json = json_encode((object) $labels, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!is_string($json)) throw new RuntimeException('Cannot encode topic labels');
        rewind($handle);
        if (fwrite($handle, $json . "\n") === false || !ftruncate($handle, strlen($json . "\n"))) {
            throw new RuntimeException('Cannot write topic labels');
        }
        fflush($handle);
        flock($handle, LOCK_UN);
    } finally {
        if (is_resource($handle)) fclose($handle);
    }
    audit($pdo, (int) $actor['user_id'], 'topic.label.update', 'topic', $id);
    Response::json(['topic_id' => $id, 'name' => trim($name)]);
}

if ($method === 'GET' && $route === '/v1/topics/labels') {
    PageAccess::requireReaderData($pdo);
    privateJsonResponse('topics.json', 'topic_labels_unavailable');
}

if ($method === 'GET' && $route === '/v1/publications/index') {
    PageAccess::requireReaderData($pdo);
    privateJsonResponse('feeds/index.json', 'publication_index_unavailable');
}

if ($method === 'GET' && $route === '/v1/publications/feed') {
    PageAccess::requireReaderData($pdo);
    $relative = $_GET['path'] ?? '';
    if (!is_string($relative)
        || !preg_match('#^(?:[a-z0-9-]+/[a-z0-9-]+\\.xml|monitors/[a-z0-9_-]+/feed\\.xml)$#D', $relative)) {
        Response::json(['error' => 'invalid_feed_path'], 400);
    }
    $root = realpath(privateApplicationRoot() . '/private/feeds');
    $file = $root === false ? false : realpath($root . '/' . $relative);
    if ($root === false || $file === false || strpos($file, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
        Response::json(['error' => 'feed_not_found'], 404);
    }
    $xml = file_get_contents($file);
    if (!is_string($xml)) Response::json(['error' => 'feed_unavailable'], 503);
    header('Content-Type: application/rss+xml; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo $xml;
    exit;
}

if ($method === 'GET' && $route === '/v1/valvomo/data') {
    requireUser($pdo, 'users.manage');
    $name = $_GET['name'] ?? '';
    if (!is_string($name) || !in_array($name, ['overview', 'tasks', 'topics'], true)) {
        Response::json(['error' => 'invalid_valvomo_data_name'], 400);
    }
    privateJsonResponse('valvomo-data/' . $name . '.json', 'valvomo_data_unavailable');
}

require __DIR__ . '/../../api/app/monitor-routes.php';

require __DIR__ . '/../../api/app/notification-routes.php';

Response::json(['error' => 'not_found'], 404);
