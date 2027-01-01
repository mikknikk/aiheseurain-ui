<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/api/app/PageAccess.php';

$root = dirname(__DIR__);
$configDirectory = $root . '/config';
$configPath = $configDirectory . '/access.php';
$directoryExisted = is_dir($configDirectory);
$original = is_file($configPath) ? file_get_contents($configPath) : null;
$property = new ReflectionProperty(PageAccess::class, 'settings');

$reset = static function () use ($property): void {
    $property->setValue(null, null);
};
$assert = static function (bool $condition, string $message): void {
    if (!$condition) {
        throw new RuntimeException($message);
    }
};

try {
    if (!is_dir($configDirectory) && !mkdir($configDirectory, 0700, true) && !is_dir($configDirectory)) {
        throw new RuntimeException('Could not create temporary config directory.');
    }

    if (is_file($configPath)) unlink($configPath);
    $reset();
    $assert(PageAccess::loginRequired(), 'A missing access configuration must require login.');

    file_put_contents($configPath, "<?php\nreturn ['require_login' => false];\n");
    $reset();
    $assert(!PageAccess::loginRequired(), 'A valid false setting must disable the general login requirement.');

    file_put_contents($configPath, "<?php\nreturn ['require_login' => 'false'];\n");
    $reset();
    $assert(PageAccess::loginRequired(), 'A non-boolean access setting must fail closed.');

    file_put_contents($configPath, "<?php\nthrow new RuntimeException('broken config');\n");
    $reset();
    $assert(PageAccess::loginRequired(), 'A configuration load failure must fail closed.');

    echo "Page access configuration tests passed.\n";
} finally {
    if ($original !== null) {
        file_put_contents($configPath, $original);
    } elseif (is_file($configPath)) {
        unlink($configPath);
    }
    if (!$directoryExisted && is_dir($configDirectory)) {
        @rmdir($configDirectory);
    }
    $reset();
}
