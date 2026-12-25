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

function monitorGithubFailureCode(int $status, array $headers, bool $validJson): string
{
    if ($status === 0) return 'monitor_github_connection_failed';
    if ($status === 401) return 'monitor_github_auth_failed';
    if ($status === 403) {
        $remaining = $headers['x-ratelimit-remaining'] ?? null;
        return $remaining === '0' ? 'monitor_github_rate_limited' : 'monitor_github_permission_denied';
    }
    if ($status === 404) return 'monitor_github_resource_not_found';
    if ($status === 409) return 'monitor_registry_conflict';
    if ($status === 422) return 'monitor_github_validation_failed';
    if ($status === 429) return 'monitor_github_rate_limited';
    if ($status >= 500) return 'monitor_github_service_unavailable';
    if ($status < 200 || $status >= 300) return 'monitor_github_request_rejected';
    return $validJson ? '' : 'monitor_github_invalid_response';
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
    $url = 'https://api.github.com' . $path;
    $raw = false;
    $responseHeaders = [];
    $status = 0;
    $transportError = '';

    // Prefer cURL because PHP-FPM can have a different stream-wrapper setup
    // from CLI, even when both use the same PHP version.
    if (function_exists('curl_init')) {
        $encodedPayload = null;
        if ($payload !== null) {
            $encodedPayload = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!is_string($encodedPayload)) {
                error_log('Monitor GitHub API request could not encode its JSON payload.');
                Response::json(['error' => 'monitor_github_request_invalid'], 500);
            }
        }

        $curl = curl_init($url);
        if ($curl === false) {
            $transportError = 'curl_init_failed';
        } else {
            curl_setopt_array($curl, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CUSTOMREQUEST => $method,
                CURLOPT_HTTPHEADER => $headers,
                CURLOPT_CONNECTTIMEOUT => 10,
                CURLOPT_TIMEOUT => 15,
                CURLOPT_SSL_VERIFYPEER => true,
                CURLOPT_SSL_VERIFYHOST => 2,
                CURLOPT_HEADERFUNCTION => static function ($handle, string $line) use (&$responseHeaders, &$status): int {
                    $length = strlen($line);
                    if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $match)) {
                        $status = (int) $match[1];
                        $responseHeaders = [];
                    } elseif (strpos($line, ':') !== false) {
                        [$name, $value] = explode(':', $line, 2);
                        $responseHeaders[strtolower(trim($name))] = trim($value);
                    }
                    return $length;
                },
            ]);
            if ($encodedPayload !== null) {
                curl_setopt($curl, CURLOPT_POSTFIELDS, $encodedPayload);
            }
            $result = curl_exec($curl);
            if ($result === false) {
                $transportError = curl_error($curl);
            } else {
                $raw = $result;
                $status = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
            }
            curl_close($curl);
        }
    } else {
        // Compatibility fallback if cURL is not loaded in this PHP runtime.
        $options = [
            'http' => [
                'method' => $method,
                'header' => implode("\r\n", $headers),
                'ignore_errors' => true,
                'timeout' => 15,
            ],
        ];
        if ($payload !== null) {
            $encodedPayload = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!is_string($encodedPayload)) {
                error_log('Monitor GitHub API request could not encode its JSON payload.');
                Response::json(['error' => 'monitor_github_request_invalid'], 500);
            }
            $options['http']['content'] = $encodedPayload;
        }
        if (function_exists('error_clear_last')) error_clear_last();
        $context = stream_context_create($options);
        $raw = @file_get_contents($url, false, $context);
        $lastError = error_get_last();
        if (is_array($lastError) && isset($lastError['message'])) {
            $transportError = (string) $lastError['message'];
        }
        foreach ($http_response_header ?? [] as $header) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $header, $match)) {
                $status = (int) $match[1];
            } elseif (strpos($header, ':') !== false) {
                [$name, $value] = explode(':', $header, 2);
                $responseHeaders[strtolower(trim($name))] = trim($value);
            }
        }
    }

    $decoded = is_string($raw) ? json_decode($raw, true) : null;
    $validJson = is_array($decoded);
    $failure = monitorGithubFailureCode($status, $responseHeaders, $validJson);
    if ($failure !== '') {
        $githubMessage = $validJson && is_string($decoded['message'] ?? null)
            ? preg_replace('/[\x00-\x1F\x7F]/', ' ', $decoded['message'])
            : null;
        $githubMessage = is_string($githubMessage) ? substr($githubMessage, 0, 300) : null;
        $requestId = $responseHeaders['x-github-request-id'] ?? null;
        $log = 'Monitor GitHub API failure: method=' . $method
            . ' status=' . $status . ' error=' . $failure;
        if ($requestId !== null) $log .= ' request_id=' . $requestId;
        if ($githubMessage !== null && $githubMessage !== '') $log .= ' message=' . $githubMessage;
        if ($status === 0) {
            $transportMessage = preg_replace('/[\x00-\x1F\x7F]/', ' ', $transportError);
            $log .= ' transport=' . substr((string) $transportMessage, 0, 300)
                . ' php=' . PHP_VERSION
                . ' curl=' . (function_exists('curl_init') ? 'yes' : 'no')
                . ' https_wrapper=' . (in_array('https', stream_get_wrappers(), true) ? 'yes' : 'no');
        }
        // Never log request headers, tokens, or request payloads.
        error_log($log);

        $response = ['error' => $failure];
        if ($status > 0) $response['github_status'] = $status;
        if ($requestId !== null && preg_match('/^[A-Za-z0-9-]{1,100}$/', $requestId)) {
            $response['github_request_id'] = $requestId;
        }
        if (isset($responseHeaders['retry-after']) && ctype_digit($responseHeaders['retry-after'])) {
            $response['retry_after'] = (int) $responseHeaders['retry-after'];
        }
        Response::json($response, $status === 409 ? 409 : 502);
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
