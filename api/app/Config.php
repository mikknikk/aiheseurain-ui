<?php
declare(strict_types=1);

final class AppConfig
{
    private static ?array $values = null;

    public static function values(): array
    {
        if (self::$values !== null) {
            return self::$values;
        }

        $path = dirname(__DIR__) . '/config.local.php';
        if (!is_file($path)) {
            throw new RuntimeException('Private API configuration file is missing.');
        }
        $values = require $path;
        if (!is_array($values)) {
            throw new RuntimeException('Private API configuration is invalid.');
        }

        $databasePath = $values['database_path'] ?? '';
        $appKey = $values['app_key'] ?? '';
        if (!is_string($databasePath) || $databasePath === '' || $databasePath[0] !== DIRECTORY_SEPARATOR) {
            throw new RuntimeException('A valid absolute database_path is required.');
        }
        if (!is_string($appKey) || strlen($appKey) < 32) {
            throw new RuntimeException('app_key must contain at least 32 characters.');
        }

        self::$values = $values;
        return self::$values;
    }
}
