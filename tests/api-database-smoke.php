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
require_once __DIR__ . '/../api/app/Response.php';
require_once __DIR__ . '/../api/app/Security.php';

$roleUser = $pdo->prepare('SELECT id FROM roles WHERE name = :name');
$roleUser->execute([':name' => 'user']);
$userRoleId = (int) $roleUser->fetchColumn();
$roleUser->execute([':name' => 'operator']);
$operatorRoleId = (int) $roleUser->fetchColumn();
$roleUser->execute([':name' => 'admin']);
$adminRoleId = (int) $roleUser->fetchColumn();

$createAccount = $pdo->prepare(
    'INSERT INTO users (username, password_hash, display_name, is_active, created_at, updated_at)
     VALUES (:username, :hash, :name, 1, :created, :updated)'
);
$accountIds = [];
foreach (['user', 'operator', 'admin'] as $roleName) {
    $createAccount->execute([
        ':username' => 'permission-' . $roleName,
        ':hash' => password_hash('correct horse battery staple', PASSWORD_DEFAULT),
        ':name' => $roleName,
        ':created' => $now,
        ':updated' => $now,
    ]);
    $accountIds[$roleName] = (int) $pdo->lastInsertId();
}
$assignRole = $pdo->prepare('INSERT INTO user_roles (user_id, role_id) VALUES (:user_id, :role_id)');
$assignRole->execute([':user_id' => $accountIds['user'], ':role_id' => $userRoleId]);
$assignRole->execute([':user_id' => $accountIds['operator'], ':role_id' => $operatorRoleId]);
$assignRole->execute([':user_id' => $accountIds['admin'], ':role_id' => $adminRoleId]);

check(Security::hasPermission($pdo, $accountIds['user'], 'reader.sync'), 'regular users can synchronize Reader state');
check(!Security::hasPermission($pdo, $accountIds['user'], 'tasks.edit'), 'regular users cannot edit Valvomo tasks');
check(Security::hasPermission($pdo, $accountIds['operator'], 'valvomo.view'), 'operators have the Valvomo view permission');
check(Security::hasPermission($pdo, $accountIds['operator'], 'tasks.view'), 'operators can view task data');
check(!Security::hasPermission($pdo, $accountIds['operator'], 'tasks.edit'), 'operators cannot edit tasks by default');
check(Security::hasPermission($pdo, $accountIds['admin'], 'tasks.edit'), 'administrators can edit tasks');
check(Security::hasPermission($pdo, $accountIds['admin'], 'users.manage'), 'administrators can manage users');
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

// A different account must not advance this account's synchronization cursor.
$createAccount->execute([
    ':username' => 'other-user',
    ':hash' => password_hash('correct horse battery staple', PASSWORD_DEFAULT),
    ':name' => 'Other User',
    ':created' => $now,
    ':updated' => $now,
]);
$otherUserId = (int) $pdo->lastInsertId();
$change->execute([':user' => $otherUserId, ':guid' => 'other-guid', ':changed' => $now]);
$readerCursor = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM article_state_changes WHERE user_id = :user');
$readerCursor->execute([':user' => $userId]);
$userReaderCursor = (int) $readerCursor->fetchColumn();
$readerCursor->execute([':user' => $otherUserId]);
$otherReaderCursor = (int) $readerCursor->fetchColumn();
check($otherReaderCursor > $userReaderCursor, 'separate accounts receive globally increasing reader change IDs');
check($userReaderCursor === 1, 'another account cannot advance the current user reader cursor');

$bookmark = $pdo->prepare(
    'INSERT INTO reader_bookmarks (user_id, article_guid, created_at, updated_at)
     VALUES (:user, :guid, :created, :updated)'
);
$bookmark->execute([':user' => $userId, ':guid' => 'test-guid-1', ':created' => $now, ':updated' => $now]);
$bookmarkState = $pdo->prepare(
    'SELECT COUNT(*) FROM reader_bookmarks WHERE user_id = :user AND article_guid = :guid'
);
$bookmarkState->execute([':user' => $userId, ':guid' => 'test-guid-1']);
check((int) $bookmarkState->fetchColumn() === 1, 'user bookmarks can be stored independently');
$readState->execute([':user' => $userId, ':guid' => 'test-guid-1']);
check((int) $readState->fetchColumn() === 1, 'adding a bookmark does not alter read state');

$bookmarkChange = $pdo->prepare(
    'INSERT INTO reader_bookmark_changes (user_id, article_guid, is_bookmarked, changed_at)
     VALUES (:user, :guid, 1, :changed)'
);
$bookmarkChange->execute([':user' => $userId, ':guid' => 'test-guid-1', ':changed' => $now]);
check((int) $pdo->query('SELECT COUNT(*) FROM reader_bookmark_changes')->fetchColumn() === 1, 'bookmark change cursor records changes');
$bookmarkChange->execute([':user' => $otherUserId, ':guid' => 'other-guid', ':changed' => $now]);
$bookmarkCursor = $pdo->prepare('SELECT COALESCE(MAX(id), 0) FROM reader_bookmark_changes WHERE user_id = :user');
$bookmarkCursor->execute([':user' => $userId]);
$userBookmarkCursor = (int) $bookmarkCursor->fetchColumn();
$bookmarkCursor->execute([':user' => $otherUserId]);
$otherBookmarkCursor = (int) $bookmarkCursor->fetchColumn();
check($otherBookmarkCursor > $userBookmarkCursor, 'separate accounts receive globally increasing bookmark change IDs');
check($userBookmarkCursor === 1, 'another account cannot advance the current user bookmark cursor');

$blocked = false;
try {
    $pdo->exec('DELETE FROM users WHERE id = ' . $userId);
} catch (PDOException $error) {
    $blocked = true;
}
check($blocked, 'foreign keys prevent deleting a user with retained reader data');
check((int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() === 5, 'user history remains intact');

fwrite(STDOUT, "All API database smoke tests passed.\n");
