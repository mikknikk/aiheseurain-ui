<?php
declare(strict_types=1);

/**
 * Server-side access checks for HTML pages and private read-only APIs.
 * The access switch lives outside the public document root in config/access.php.
 * Missing or malformed configuration fails closed.
 */
final class PageAccess
{
    private static ?array $settings = null;

    public static function settings(): array
    {
        if (self::$settings !== null) return self::$settings;
        $root = dirname(__DIR__, 2);
        $path = $root . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'access.php';
        if (!is_file($path)) return self::$settings = ['require_login' => true];
        try {
            $settings = require $path;
        } catch (Throwable $error) {
            error_log('Aiheseurain access configuration could not be loaded: ' . $error->getMessage());
            return self::$settings = ['require_login' => true];
        }
        if (!is_array($settings) || !array_key_exists('require_login', $settings)
            || !is_bool($settings['require_login'])) {
            error_log('Aiheseurain access configuration is invalid; login is required.');
            return self::$settings = ['require_login' => true];
        }
        return self::$settings = $settings;
    }

    public static function loginRequired(): bool
    {
        return self::settings()['require_login'];
    }

    public static function requirePage(?string $permission = null): ?array
    {
        require_once __DIR__ . '/Config.php';
        require_once __DIR__ . '/Database.php';
        require_once __DIR__ . '/Response.php';
        require_once __DIR__ . '/Security.php';
        $pdo = Database::connect();
        $user = Security::current($pdo);

        if ($permission !== null || self::loginRequired()) {
            if ($user === null) {
                $target = (string) ($_SERVER['REQUEST_URI'] ?? '/');
                if ($target === '' || $target[0] !== '/' || strpos($target, '//') === 0) $target = '/';
                header('Location: /login/?return=' . rawurlencode($target), true, 302);
                exit;
            }
        }
        if ($permission !== null && !Security::hasPermission($pdo, (int) $user['user_id'], $permission)) {
            http_response_code(403);
            header('Content-Type: text/html; charset=utf-8');
            header('Cache-Control: no-store');
            echo '<!doctype html><html lang="fi"><meta charset="utf-8"><title>Ei käyttöoikeutta</title><h1>Ei käyttöoikeutta</h1><p>Sinulla ei ole oikeutta tähän näkymään.</p></html>';
            exit;
        }
        return $user;
    }

    public static function requireReaderData(PDO $pdo): void
    {
        if (self::loginRequired()) Security::requirePermission($pdo, 'reader.read');
    }
}
