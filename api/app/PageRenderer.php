<?php
declare(strict_types=1);

final class PageRenderer
{
    public static function dispatch(): void
    {
        require_once __DIR__ . '/PageAccess.php';
        $path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
        $path = trim($path, '/');
        $path = $path === '' ? '/' : '/' . $path . '/';
        $routes = [
            '/' => ['index.html', null],
            '/lukija/' => ['lukija/index.html', null],
            '/lukija/screenings/' => ['lukija/screenings/index.html', null],
            '/lukija/tv/' => ['lukija/tv/index.html', null],
            '/lukija/bingo/' => ['lukija/bingo/index.html', null],
            '/valvomo/' => ['valvomo/index.html', 'users.manage'],
            '/valvomo/tasks/' => ['valvomo/tasks/index.html', 'users.manage'],
            '/valvomo/monitors/' => ['valvomo/monitors/index.html', 'users.manage'],
            '/valvomo/notifications/' => ['valvomo/notifications/index.html', 'users.manage'],
            '/valvomo/profiles/' => ['valvomo/profiles/index.html', 'users.manage'],
            '/valvomo/task-types/' => ['valvomo/task-types/index.html', 'users.manage'],
            '/valvomo/topics/' => ['valvomo/topics/index.html', 'users.manage'],
        ];
        if (!isset($routes[$path])) {
            http_response_code(404);
            exit('Sivua ei löytynyt.');
        }

        [$template, $permission] = $routes[$path];
        PageAccess::requirePage($permission);
        $root = dirname(__DIR__, 2);
        $templatePath = $root . '/private-pages/templates.json';
        $raw = is_file($templatePath) ? file_get_contents($templatePath) : false;
        $templates = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($templates) || !isset($templates[$template]) || !is_string($templates[$template])) {
            error_log('Aiheseurain private page template is missing: ' . $template);
            http_response_code(503);
            header('Cache-Control: no-store');
            exit('Sivupohja ei ole käytettävissä.');
        }

        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        echo $templates[$template];
    }
}
