<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/app/Config.php';
require_once dirname(__DIR__) . '/app/Database.php';

try {
    AppConfig::values();
} catch (Throwable $error) {
    fwrite(STDERR, "Private API configuration is missing or invalid.\n");
    exit(1);
}

$pdo = Database::connect();
Database::migrate($pdo);

$count = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
if ($count > 0) {
    fwrite(STDERR, "The database already contains users; initial administrator creation is disabled.\n");
    exit(1);
}

$username = $argv[1] ?? '';
$password = getenv('AIHESEURAIN_INITIAL_ADMIN_PASSWORD') ?: '';
$displayName = getenv('AIHESEURAIN_INITIAL_ADMIN_NAME') ?: $username;

if (!preg_match('/^[a-zA-Z0-9._-]{3,100}$/', $username)) {
    fwrite(STDERR, "Usage: AIHESEURAIN_INITIAL_ADMIN_PASSWORD='...' php create-admin.php username\n");
    exit(1);
}
if (strlen($password) < 12 || strlen($password) > 1024) {
    fwrite(STDERR, "Set AIHESEURAIN_INITIAL_ADMIN_PASSWORD to a password of at least 12 characters.\n");
    exit(1);
}
if ($displayName === '' || strlen($displayName) > 160) {
    fwrite(STDERR, "AIHESEURAIN_INITIAL_ADMIN_NAME is invalid.\n");
    exit(1);
}

$role = $pdo->prepare("SELECT id FROM roles WHERE name = 'admin'");
$role->execute();
$roleId = $role->fetchColumn();
if (!$roleId) {
    fwrite(STDERR, "The admin role is missing from the database schema.\n");
    exit(1);
}

$now = gmdate('Y-m-d H:i:s');
$insert = $pdo->prepare(
    'INSERT INTO users (username, password_hash, display_name, is_active, created_at, updated_at)
     VALUES (:username, :password_hash, :display_name, 1, :created_at, :updated_at)'
);
$insert->execute([
    ':username' => $username,
    ':password_hash' => password_hash($password, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT),
    ':display_name' => $displayName,
    ':created_at' => $now,
    ':updated_at' => $now,
]);
$userId = (int) $pdo->lastInsertId();

$assign = $pdo->prepare('INSERT INTO user_roles (user_id, role_id) VALUES (:user_id, :role_id)');
$assign->execute([':user_id' => $userId, ':role_id' => $roleId]);

fwrite(STDOUT, "Initial administrator created (user id {$userId}).\n");
