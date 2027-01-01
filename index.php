<?php
declare(strict_types=1);
$documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
if ($documentRoot === false) {
    http_response_code(500);
    exit('Sovelluksen juurihakemistoa ei löytynyt.');
}
try {
    require_once dirname($documentRoot) . '/api/app/PageRenderer.php';
    PageRenderer::dispatch();
} catch (Throwable $error) {
    $log = dirname($documentRoot) . '/page-render-error.log';
    error_log(gmdate('c') . ' ' . get_class($error) . ': ' . $error->getMessage() . ' at ' . $error->getFile() . ':' . $error->getLine() . PHP_EOL, 3, $log);
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    exit('Etusivun lataaminen epäonnistui. Yritä myöhemmin uudelleen.');
}
