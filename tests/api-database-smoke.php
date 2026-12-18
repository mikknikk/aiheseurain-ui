<?php
declare(strict_types=1);

require_once __DIR__ . '/../api/app/Database.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, "FAIL: {$message}\n");
        exit(1);
    }
    fwrite(STDOUT, "PASS: {$message}\n");
}

$pdo = new PDO('sqlite::memory:', null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);
$pdo->exec('PRAGMA foreign_keys = ON');
Database::migrate($pdo);

$roles = $pdo->query('SELECT name FROM roles ORDER BY name')->fetchAll();
check(count($roles) === 3, 'initial roles are created');

$adminPermissions = $pdo->query(
    "SELECT COUNT(*) FROM role_permissions rp
     JOIN roles r ON r.id = rp.role_id
     WHERE r.name = 'admin'"
)->fetchColumn();
check((int) $adminPermissions === 7, 'administrator receives all initial permissions');

$now = gmdate('Y-m-d H:i:s');
$insert = $pdo->prepare(
    'INSERT INTO users (username, password_hash, display_name, is_active, created_at, updated_at)
     VALUES (:username, :hash, :name, 1, :created, :updated)'
);
$insert->execute([
    ':username' => 'test-user',
    ':hash' => password_hash('correct horse battery staple', PASSWORD_DEFAULT),
    ':name' => 'Test User',
    ':created' => $now,
    ':updated' => $now,
]);
$userId = (int) $pdo->lastInsertId();

$state = $pdo->prepare(
    'INSERT INTO article_states (user_id, article_guid, is_read, updated_at)
     VALUES (:user, :guid, 1, :updated)'
);
$state->execute([':user' => $userId, ':guid' => 'test-guid-1', ':updated' => $now]);
$readState = $pdo->prepare('SELECT is_read FROM article_states WHERE user_id = :user AND article_guid = :guid');
$readState->execute([':user' => $userId, ':guid' => 'test-guid-1']);
check((int) $readState->fetchColumn() === 1, 'user article state can be stored');

$change = $pdo->prepare(
    'INSERT INTO article_state_changes (user_id, article_guid, is_read, changed_at)
     VALUES (:user, :guid, 1, :changed)'
);
$change->execute([':user' => $userId, ':guid' => 'test-guid-1', ':changed' => $now]);
check((int) $pdo->query('SELECT COUNT(*) FROM article_state_changes')->fetchColumn() === 1, 'reader change cursor records changes');

$blocked = false;
try {
    $pdo->exec('DELETE FROM users WHERE id = ' . $userId);
} catch (PDOException $error) {
    $blocked = true;
}
check($blocked, 'foreign keys prevent deleting a user with retained reader data');
check((int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() === 1, 'user history remains intact');

fwrite(STDOUT, "All API database smoke tests passed.\n");
