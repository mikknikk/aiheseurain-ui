<?php
declare(strict_types=1);
$documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
if ($documentRoot === false) {
    http_response_code(500);
    exit('Sovelluksen juurihakemistoa ei löytynyt.');
}
require_once dirname($documentRoot) . '/api/app/PageRenderer.php';
PageRenderer::dispatch();
