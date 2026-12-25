<?php
declare(strict_types=1);

final class Database
{
    public static function connect(): PDO
    {
        $path = AppConfig::values()['database_path'];

        if ($path[0] !== DIRECTORY_SEPARATOR) {
            throw new RuntimeException('The database path must be absolute.');
        }

        $directory = dirname($path);
        if (!is_dir($directory) || !is_writable($directory)) {
            throw new RuntimeException('The private database directory is unavailable or not writable.');
        }

        $databaseDirectory = realpath($directory);
        $applicationRoot = realpath(dirname(__DIR__, 2));
        $publicDirectory = $applicationRoot === false
            ? false
            : realpath($applicationRoot . DIRECTORY_SEPARATOR . 'public');

        // Always protect the application's actual public directory. This also
        // works for CLI commands, where DOCUMENT_ROOT may be unset or misleading.
        if ($databaseDirectory !== false && $publicDirectory !== false &&
            ($databaseDirectory === $publicDirectory ||
             strpos($databaseDirectory, $publicDirectory . DIRECTORY_SEPARATOR) === 0)) {
            throw new RuntimeException('The database must be stored outside the public document root.');
        }

        // In web requests, also protect the document root configured by the host.
        // CLI environments can expose an unrelated DOCUMENT_ROOT, so do not use it there.
        if (PHP_SAPI !== 'cli') {
            $documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
            if ($databaseDirectory !== false && $documentRoot !== false &&
                ($databaseDirectory === $documentRoot ||
                 strpos($databaseDirectory, $documentRoot . DIRECTORY_SEPARATOR) === 0)) {
                throw new RuntimeException('The database must be stored outside the public document root.');
            }
        }

        $pdo = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON');
        // Allow short concurrent sync transactions to finish instead of failing immediately.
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

        $migrations = [
            1 => '001_initial.sql',
            2 => '002_reader_bookmarks.sql',
            3 => '003_remove_session_last_used_at.sql',
            4 => '004_notifications.sql',
            5 => '005_notification_time_cutoffs.sql',
            6 => '006_notification_templates.sql',
            7 => '007_notification_messages.sql',
            8 => '008_notification_monitor_id.sql',
            9 => '009_monitor_id_format.sql',
            10 => '010_notification_payload_monitor_ids.sql',
        ];
        foreach ($migrations as $migrationVersion => $filename) {
            $currentVersion = (int) $pdo->query('SELECT COALESCE(MAX(version), 0) FROM schema_migrations')->fetchColumn();
            if ($currentVersion >= $migrationVersion) continue;
            $schemaPath = dirname(__DIR__) . '/database/sqlite/' . $filename;
            $sql = file_get_contents($schemaPath);
            if ($sql === false) {
                throw new RuntimeException('Database migration could not be read: ' . $filename);
            }
            if ($migrationVersion === 5) {
                // The event scanner may already have added these columns before
                // the API migration runner sees this version.
                $columns = array_column($pdo->query('PRAGMA table_info(notification_rules)')->fetchAll(PDO::FETCH_ASSOC), 'name');
                $statements = [];
                if (!in_array('publication_after', $columns, true)) $statements[] = 'ALTER TABLE notification_rules ADD COLUMN publication_after TEXT';
                if (!in_array('screening_after', $columns, true)) $statements[] = 'ALTER TABLE notification_rules ADD COLUMN screening_after TEXT';
                $sql = implode(";\n", $statements);
            }
            if ($migrationVersion === 8) {
                // The notification event scanner can add this column before
                // the API migration runner reaches version 8.
                $columns = array_column($pdo->query('PRAGMA table_info(notification_rules)')->fetchAll(PDO::FETCH_ASSOC), 'name');
                $sql = in_array('monitor_id', $columns, true)
                    ? ''
                    : 'ALTER TABLE notification_rules ADD COLUMN monitor_id TEXT';
            }
            $pdo->beginTransaction();
            try {
                if (trim($sql) !== '') $pdo->exec($sql);
                if ($migrationVersion === 10) {
                    $ids = json_decode('{"striimauskulttuuri-news-report":"striimauskulttuuri_news-report_striimaajat-ja-aiheet","euroviisut-news-report":"euroviisut_news-report","tokusatsu-review":"tokusatsu_review","taylor-swift-news-report":"taylor-swift_news-report","gurmeet-ram-rahim-news-report":"gurmeet-ram-rahim_news-report","avaruus-news-report":"avaruus_news-report","tolkien-news-report":"tolkien_news-report","ohjelmoitava-elektroniikka-practical-guide":"ohjelmoitava-elektroniikka_practical-guide","muumit-news-report":"muumit_news-report","intialaiset-elokuvat-news-report":"intialaiset-elokuvat_news-report_intialaiset-elokuvantekijat","intialaiset-elokuvat-screening-monitor":"intialaiset-elokuvat_screening-monitor","wakaliwood-news-report":"wakaliwood_news-report","muumit-event-monitor":"muumit_event-monitor","shakkidraamat-news-report":"shakkidraamat_news-report","uutiset-news-report":"uutiset_news-report","tokusatsu-news-report":"tokusatsu_news-report"}', true);
                    $rows = $pdo->query('SELECT id, payload FROM notification_queue')->fetchAll(PDO::FETCH_ASSOC);
                    $update = $pdo->prepare('UPDATE notification_queue SET payload = ? WHERE id = ?');
                    foreach ($rows as $row) {
                        $payload = json_decode($row['payload'], true);
                        if (!is_array($payload) || !isset($payload['monitor_id'])) continue;
                        $old = $payload['monitor_id'];
                        if (!is_string($old) || !isset($ids[$old])) continue;
                        $payload['monitor_id'] = $ids[$old];
                        $update->execute([json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), $row['id']]);
                    }
                }
                $statement = $pdo->prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (:version, :applied_at)');
                $statement->execute([
                    ':version' => $migrationVersion,
                    ':applied_at' => gmdate('Y-m-d H:i:s'),
                ]);
                $pdo->commit();
            } catch (Throwable $error) {
                if ($pdo->inTransaction()) $pdo->rollBack();
                throw $error;
            }
        }
    }
}
