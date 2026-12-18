<?php
declare(strict_types=1);

final class Database
{
    public static function connect(): PDO
    {
        $path = getenv('AIHESEURAIN_DB_PATH');
        if (!$path) {
            throw new RuntimeException('AIHESEURAIN_DB_PATH is not configured.');
        }

        if ($path[0] !== DIRECTORY_SEPARATOR) {
            throw new RuntimeException('AIHESEURAIN_DB_PATH must be an absolute path.');
        }

        $directory = dirname($path);
        if (!is_dir($directory) || !is_writable($directory)) {
            throw new RuntimeException('The private database directory is unavailable or not writable.');
        }

        $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
        $databaseDirectory = realpath($directory);
        if ($documentRoot && $databaseDirectory &&
            ($databaseDirectory === $documentRoot ||
             strpos($databaseDirectory, $documentRoot . DIRECTORY_SEPARATOR) === 0)) {
            throw new RuntimeException('The database must be stored outside the public document root.');
        }

        $pdo = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA busy_timeout = 5000');

        return $pdo;
    }

    public static function migrate(PDO $pdo): void
    {
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            )'
        );

        $version = (int) $pdo->query('SELECT COALESCE(MAX(version), 0) FROM schema_migrations')->fetchColumn();
        if ($version < 1) {
            $schemaPath = dirname(__DIR__) . '/database/sqlite/001_initial.sql';
            $sql = file_get_contents($schemaPath);
            if ($sql === false) {
                throw new RuntimeException('Initial database schema could not be read.');
            }

            $pdo->beginTransaction();
            try {
                $pdo->exec($sql);
                $statement = $pdo->prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, :applied_at)');
                $statement->execute([':applied_at' => gmdate('Y-m-d H:i:s')]);
                $pdo->commit();
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $error;
            }
        }
    }
}
