<?php
declare(strict_types=1);

final class Security
{
    private const COOKIE_NAME = 'aiheseurain_session';
    private const SESSION_DAYS = 30;

    public static function appKey(): string
    {
        return AppConfig::values()['app_key'];
    }

    public static function issueSession(PDO $pdo, int $userId): array
    {
        $token = bin2hex(random_bytes(32));
        $tokenHash = hash('sha256', $token);
        $csrf = hash_hmac('sha256', $token, self::appKey());
        $now = gmdate('Y-m-d H:i:s');
        $expires = gmdate('Y-m-d H:i:s', time() + self::SESSION_DAYS * 86400);

        $statement = $pdo->prepare(
            'INSERT INTO sessions (user_id, token_hash, csrf_token_hash, created_at, expires_at)
             VALUES (:user_id, :token_hash, :csrf_hash, :created_at, :expires_at)'
        );
        $statement->execute([
            ':user_id' => $userId,
            ':token_hash' => $tokenHash,
            ':csrf_hash' => hash('sha256', $csrf),
            ':created_at' => $now,
            ':expires_at' => $expires,
        ]);

        self::setCookie($token, time() + self::SESSION_DAYS * 86400);
        return ['csrf_token' => $csrf];
    }

    public static function current(PDO $pdo): ?array
    {
        $token = $_COOKIE[self::COOKIE_NAME] ?? '';
        if (!is_string($token) || !preg_match('/^[a-f0-9]{64}$/', $token)) {
            return null;
        }

        $statement = $pdo->prepare(
            'SELECT s.id AS session_id, s.user_id, s.csrf_token_hash, s.expires_at,
                    u.username, u.display_name, u.is_active
             FROM sessions s
             JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = :token_hash AND s.revoked_at IS NULL
             LIMIT 1'
        );
        $statement->execute([':token_hash' => hash('sha256', $token)]);
        $row = $statement->fetch();

        if (!$row || (int) $row['is_active'] !== 1 || $row['expires_at'] < gmdate('Y-m-d H:i:s')) {
            return null;
        }

        $csrf = hash_hmac('sha256', $token, self::appKey());
        if (!hash_equals((string) $row['csrf_token_hash'], hash('sha256', $csrf))) {
            return null;
        }

        // Migrate sessions created before the cookie path was widened from /api/ to /.
        // Reissuing the same token also expires the legacy path-scoped cookie.
        $expiresTimestamp = strtotime((string) $row['expires_at'] . ' UTC');
        if ($expiresTimestamp !== false) {
            self::setCookie($token, $expiresTimestamp);
        }

        $roles = $pdo->prepare(
            'SELECT r.name FROM roles r
             JOIN user_roles ur ON ur.role_id = r.id
             WHERE ur.user_id = :user_id ORDER BY r.name'
        );
        $roles->execute([':user_id' => $row['user_id']]);
        $row['roles'] = array_column($roles->fetchAll(), 'name');
        $row['csrf_token'] = $csrf;

        return $row;
    }

    public static function hasPermission(PDO $pdo, int $userId, string $permission): bool
    {
        $statement = $pdo->prepare(
            'SELECT COUNT(*) FROM user_roles ur
             JOIN role_permissions rp ON rp.role_id = ur.role_id
             JOIN permissions p ON p.id = rp.permission_id
             WHERE ur.user_id = :user_id AND p.name = :permission'
        );
        $statement->execute([
            ':user_id' => $userId,
            ':permission' => $permission,
        ]);

        return (int) $statement->fetchColumn() > 0;
    }

    public static function requirePermission(PDO $pdo, string $permission): array
    {
        $user = self::current($pdo);
        if (!$user) {
            Response::json(['error' => 'authentication_required'], 401);
        }

        if (!self::hasPermission($pdo, (int) $user['user_id'], $permission)) {
            Response::json(['error' => 'permission_denied'], 403);
        }

        return $user;
    }

    public static function requireCsrf(array $user): void
    {
        $provided = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($provided) || !hash_equals((string) $user['csrf_token'], $provided)) {
            Response::json(['error' => 'csrf_validation_failed'], 403);
        }
    }

    public static function closeCurrent(PDO $pdo, array $user): void
    {
        $statement = $pdo->prepare('UPDATE sessions SET revoked_at = :now WHERE id = :id');
        $statement->execute([':now' => gmdate('Y-m-d H:i:s'), ':id' => $user['session_id']]);
        self::clearCookie();
    }

    public static function closeAll(PDO $pdo, int $userId): void
    {
        $statement = $pdo->prepare(
            'UPDATE sessions SET revoked_at = :now WHERE user_id = :user_id AND revoked_at IS NULL'
        );
        $statement->execute([':now' => gmdate('Y-m-d H:i:s'), ':user_id' => $userId]);
        self::clearCookie();
    }

    public static function setCookie(string $token, int $expires): void
    {
        // Remove the former API-only cookie before issuing the site-wide cookie.
        setcookie(self::COOKIE_NAME, '', [
            'expires' => time() - 3600,
            'path' => '/api/',
            'secure' => true,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        setcookie(self::COOKIE_NAME, $token, [
            'expires' => $expires,
            'path' => '/',
            'secure' => true,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function clearCookie(): void
    {
        foreach (['/', '/api/'] as $path) {
            setcookie(self::COOKIE_NAME, '', [
                'expires' => time() - 3600,
                'path' => $path,
                'secure' => true,
                'httponly' => true,
                'samesite' => 'Lax',
            ]);
        }
    }

    public static function passwordAlgorithm(): string|int|null
    {
        return defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT;
    }
}
