<?php
declare(strict_types=1);

/*
 * Monitor definitions are version-controlled in aiheseurain/tasks/monitors.json.
 * The API writes through GitHub Contents API so server-side edits cannot be
 * overwritten by the next deployment and queue workflows see the same source.
 */

function monitorRepositorySettings(): array
{
    $config = AppConfig::values();
    $token = $config['github_token'] ?? '';
    $repository = $config['github_repository'] ?? 'mikknikk/aiheseurain';
    if (!is_string($token) || trim($token) === ''
        || !is_string($repository)
        || !preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#D', $repository)) {
        Response::json(['error' => 'monitor_repository_unavailable'], 503);
    }
    return [$token, $repository];
}

function monitorGithubRequest(string $method, string $path, ?array $payload = null): array
{
    [$token] = monitorRepositorySettings();
    $headers = [
        'Accept: application/vnd.github+json',
        'Authorization: Bearer ' . $token,
        'X-GitHub-Api-Version: 2022-11-28',
        'User-Agent: Aiheseurain-Monitor-Manager',
        'Content-Type: application/json',
    ];
    $options = [
        'http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'ignore_errors' => true,
            'timeout' => 15,
        ],
    ];
    if ($payload !== null) {
        $options['http']['content'] = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    $context = stream_context_create($options);
    $raw = @file_get_contents('https://api.github.com' . $path, false, $context);
    $status = 0;
    foreach ($http_response_header ?? [] as $header) {
        if (preg_match('#^HTTP/\S+\s+(\d{3})#', $header, $match)) {
            $status = (int) $match[1];
        }
    }
    $decoded = is_string($raw) ? json_decode($raw, true) : null;
    if ($status < 200 || $status >= 300 || !is_array($decoded)) {
        error_log('Monitor GitHub API request failed with HTTP ' . $status);
        Response::json(['error' => $status === 409 ? 'monitor_registry_conflict' : 'monitor_repository_request_failed'], $status === 409 ? 409 : 502);
    }
    return $decoded;
}

function monitorRegistryRead(): array
{
    [, $repository] = monitorRepositorySettings();
    $path = '/repos/' . $repository . '/contents/tasks/monitors.json?ref=main';
    $file = monitorGithubRequest('GET', $path);
    if (!isset($file['content']) || !is_string($file['content'])) {
        Response::json(['error' => 'monitor_registry_invalid'], 502);
    }
    $raw = base64_decode(str_replace("\n", '', $file['content']), true);
    $registry = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($registry) || ($registry['schema_version'] ?? null) !== 1
        || !is_array($registry['monitors'] ?? null)) {
        Response::json(['error' => 'monitor_registry_invalid'], 502);
    }
    $seen = [];
    foreach ($registry['monitors'] as $monitor) {
        if (!is_array($monitor) || !monitorDefinitionValid($monitor)
            || isset($seen[$monitor['monitor_id']])) {
            Response::json(['error' => 'monitor_registry_invalid'], 502);
        }
        $seen[$monitor['monitor_id']] = true;
    }
    return [$registry, $file['sha'] ?? null, $repository];
}

function monitorDefinitionValid(array $monitor): bool
{
    $slug = '/^[a-z0-9]+(?:-[a-z0-9]+)*(?:_[a-z0-9]+(?:-[a-z0-9]+)*)*$/D';
    foreach (['monitor_id', 'topic_id', 'task_type_id'] as $field) {
        if (!isset($monitor[$field]) || !is_string($monitor[$field])
            || strlen($monitor[$field]) > 100 || !preg_match($slug, $monitor[$field])) {
            return false;
        }
    }
    if (!isset($monitor['display_name']) || !is_string($monitor['display_name'])
        || trim($monitor['display_name']) === '' || strlen($monitor['display_name']) > 160
        || !isset($monitor['profiles']) || !is_array($monitor['profiles'])
        || !isset($monitor['active']) || !is_bool($monitor['active'])) {
        return false;
    }
    $profiles = [];
    foreach ($monitor['profiles'] as $profile) {
        if (!is_string($profile) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $profile)
            || isset($profiles[$profile])) {
            return false;
        }
        $profiles[$profile] = true;
    }
    return true;
}

function monitorRegistryWrite(array $registry, string $sha, string $repository, string $message): string
{
    $path = '/repos/' . $repository . '/contents/tasks/monitors.json';
    $result = monitorGithubRequest('PUT', $path, [
        'message' => $message,
        'content' => base64_encode(json_encode($registry, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"),
        'sha' => $sha,
        'branch' => 'main',
    ]);
    return (string) ($result['commit']['sha'] ?? '');
}

function monitorInputProfiles($value): ?array
{
    if (!is_array($value) || count($value) > 30) return null;
    $profiles = [];
    foreach ($value as $profile) {
        if (!is_string($profile) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $profile)
            || in_array($profile, $profiles, true)) return null;
        $profiles[] = $profile;
    }
    return $profiles;
}

if ($route === '/v1/monitors' && $method === 'GET') {
    $config = AppConfig::values();
    $canEdit = is_string($config['github_token'] ?? null) && trim($config['github_token']) !== '';
    if ($canEdit) {
        // Read the canonical GitHub version after a write, even before deployment finishes.
        [$registry] = monitorRegistryRead();
    } else {
        $databasePath = $config['database_path'];
        $registryPath = dirname(dirname($databasePath)) . '/tasks/monitors.json';
        $raw = is_file($registryPath) ? file_get_contents($registryPath) : false;
        $registry = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($registry) || ($registry['schema_version'] ?? null) !== 1
            || !is_array($registry['monitors'] ?? null)) {
            Response::json(['error' => 'monitor_registry_unavailable'], 503);
        }
        $seen = [];
        foreach ($registry['monitors'] as $monitor) {
            if (!is_array($monitor) || !monitorDefinitionValid($monitor)
                || isset($seen[$monitor['monitor_id']])) {
                Response::json(['error' => 'monitor_registry_invalid'], 500);
            }
            $seen[$monitor['monitor_id']] = true;
        }
    }
    Response::json(['monitors' => $registry['monitors'], 'can_edit' => $canEdit]);
}

if ($route === '/v1/monitors' && $method === 'POST') {
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $body = Response::body();
    $monitorId = $body['monitor_id'] ?? '';
    $topicId = $body['topic_id'] ?? '';
    $taskTypeId = $body['task_type_id'] ?? '';
    $displayName = trim((string) ($body['display_name'] ?? ''));
    $profiles = monitorInputProfiles($body['profiles'] ?? []);
    $active = $body['active'] ?? true;
    $slug = '/^[a-z0-9]+(?:-[a-z0-9]+)*(?:_[a-z0-9]+(?:-[a-z0-9]+)*)*$/D';
    if (!is_string($monitorId) || !preg_match($slug, $monitorId) || strlen($monitorId) > 80
        || !is_string($topicId) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $topicId)
        || !is_string($taskTypeId) || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $taskTypeId)
        || $displayName === '' || strlen($displayName) > 160 || $profiles === null || !is_bool($active)) {
        Response::json(['error' => 'invalid_monitor_definition'], 422);
    }
    [$registry, $sha, $repository] = monitorRegistryRead();
    foreach ($registry['monitors'] as $existing) {
        if ($existing['monitor_id'] === $monitorId) Response::json(['error' => 'monitor_id_already_used'], 409);
    }
    $monitor = [
        'monitor_id' => $monitorId,
        'topic_id' => $topicId,
        'task_type_id' => $taskTypeId,
        'display_name' => $displayName,
        'profiles' => $profiles,
        'active' => $active,
    ];
    if (isset($body['initial_period_start'])) {
        if (!is_string($body['initial_period_start'])
            || !preg_match('/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?::\\d{2})?(?:Z|[+-]\\d{2}:\\d{2})$/D', $body['initial_period_start'])
            || strtotime($body['initial_period_start']) === false) {
            Response::json(['error' => 'invalid_initial_period_start'], 422);
        }
        $monitor['initial_period_start'] = $body['initial_period_start'];
    }
    $registry['monitors'][] = $monitor;
    $commit = monitorRegistryWrite($registry, (string) $sha, $repository, 'Add monitor ' . $monitorId);
    audit($pdo, (int) $actor['user_id'], 'monitor.create', 'monitor', $monitorId, ['commit' => $commit]);
    Response::json(['monitor' => $monitor, 'commit' => $commit], 201);
}

if (preg_match('#^/v1/monitors/([a-z0-9_-]{1,80})$#D', $route, $matches)
    && in_array($method, ['PUT', 'PATCH'], true)) {
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $monitorId = $matches[1];
    [$registry, $sha, $repository] = monitorRegistryRead();
    $index = null;
    foreach ($registry['monitors'] as $i => $entry) {
        if ($entry['monitor_id'] === $monitorId) { $index = $i; break; }
    }
    if ($index === null) Response::json(['error' => 'monitor_not_found'], 404);
    $body = Response::body();
    if ($method === 'PUT') {
        $displayName = trim((string) ($body['display_name'] ?? ''));
        $profiles = monitorInputProfiles($body['profiles'] ?? null);
        if ($displayName === '' || strlen($displayName) > 160 || $profiles === null) {
            Response::json(['error' => 'invalid_monitor_update'], 422);
        }
        $registry['monitors'][$index]['display_name'] = $displayName;
        $registry['monitors'][$index]['profiles'] = $profiles;
        $action = 'monitor.update';
        $message = 'Update monitor ' . $monitorId;
    } else {
        if (!is_bool($body['active'] ?? null)) Response::json(['error' => 'active_must_be_boolean'], 422);
        $registry['monitors'][$index]['active'] = $body['active'];
        $action = $body['active'] ? 'monitor.activate' : 'monitor.deactivate';
        $message = ($body['active'] ? 'Activate monitor ' : 'Deactivate monitor ') . $monitorId;
    }
    $commit = monitorRegistryWrite($registry, (string) $sha, $repository, $message);
    audit($pdo, (int) $actor['user_id'], $action, 'monitor', $monitorId, ['commit' => $commit]);
    Response::json(['monitor' => $registry['monitors'][$index], 'commit' => $commit]);
}
