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

function monitorGithubRequest(string $method, string $path, ?array $payload = null, bool $allowNotFound = false): array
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

    if ($status === 404 && $allowNotFound) return [];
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
        || !isset($monitor['active']) || !is_bool($monitor['active'])
        || (isset($monitor['feed_description']) && (!is_string($monitor['feed_description']) || strlen($monitor['feed_description']) > 500))) {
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


function monitorFeedPath(string $monitorId): string
{
    return 'monitors/' . $monitorId . '/feed.xml';
}

function monitorEmptyFeed(string $title, string $description, string $monitorId): string
{
    $escape = static function (string $value): string {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    };
    return "<?xml version='1.0' encoding='utf-8'?>\n"
        . "<rss xmlns:content=\"http://purl.org/rss/1.0/modules/content/\" version=\"2.0\">\n"
        . "  <channel>\n"
        . "    <title>" . $escape($title) . "</title>\n"
        . "    <link>https://mikknikk.github.io/aiheseurain/</link>\n"
        . "    <description>" . $escape($description) . "</description>\n"
        . "    <language>fi</language>\n"
        . "    <category domain=\"monitor\">" . $escape($monitorId) . "</category>\n"
        . "  </channel>\n"
        . "</rss>\n";
}

function monitorFeedIndexEntry(array $monitor): array
{
    return [
        'topic_id' => $monitor['topic_id'],
        'task_type_id' => $monitor['task_type_id'],
        'monitor_id' => $monitor['monitor_id'],
        'path' => monitorFeedPath($monitor['monitor_id']),
    ];
}

function monitorPublicationEnsureFeed(array $monitor): void
{
    $config = AppConfig::values();
    $publicationRepository = $config['github_publications_repository'] ?? 'mikknikk/aiheseurain-publications';
    if (!is_string($publicationRepository)
        || !preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#D', $publicationRepository)) {
        Response::json(['error' => 'monitor_publications_repository_unavailable'], 503);
    }

    $topicFeedPath = $monitor['topic_id'] . '/' . $monitor['task_type_id'] . '.xml';
    $monitorFeedPath = 'monitors/' . $monitor['monitor_id'] . '/feed.xml';
    $topicFeedApiPath = '/repos/' . $publicationRepository . '/contents/feeds/' . $topicFeedPath . '?ref=main';
    $monitorFeedApiPath = '/repos/' . $publicationRepository . '/contents/feeds/' . $monitorFeedPath . '?ref=main';

    // Ensure the shared topic/task-type feed exists without replacing existing publications.
    $existingTopicFeed = monitorGithubRequest('GET', $topicFeedApiPath, null, true);
    if (!$existingTopicFeed) {
        $topicFeed = monitorEmptyFeed(
            'Aiheseurain: ' . $monitor['topic_id'] . ' — ' . $monitor['task_type_id'],
            'Aiheseuraimen ' . $monitor['topic_id'] . '-aiheen ' . $monitor['task_type_id'] . '-julkaisut.',
            $monitor['task_type_id']
        );
        // The shared feed is categorized by task type, not by an individual monitor.
        $topicFeed = str_replace(
            '<category domain="monitor">' . htmlspecialchars($monitor['task_type_id'], ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</category>',
            '<category domain="task_type">' . htmlspecialchars($monitor['task_type_id'], ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</category>',
            $topicFeed
        );
        monitorGithubRequest('PUT', '/repos/' . $publicationRepository . '/contents/feeds/' . $topicFeedPath, [
            'message' => 'Create shared feed for ' . $monitor['topic_id'] . '/' . $monitor['task_type_id'],
            'content' => base64_encode($topicFeed),
            'branch' => 'main',
        ]);
    }

    // Ensure the monitor-specific feed exists as a separate filtered view.
    $existingMonitorFeed = monitorGithubRequest('GET', $monitorFeedApiPath, null, true);
    if (!$existingMonitorFeed) {
        $description = trim((string) ($monitor['feed_description'] ?? ''));
        if ($description === '') {
            $description = 'Aiheseuraimen ' . $monitor['display_name'] . ' -seurannan RSS-syöte';
        }
        $feed = monitorEmptyFeed(
            'Aiheseurain: ' . $monitor['display_name'],
            $description,
            $monitor['monitor_id']
        );
        monitorGithubRequest('PUT', '/repos/' . $publicationRepository . '/contents/feeds/' . $monitorFeedPath, [
            'message' => 'Create empty feed for monitor ' . $monitor['monitor_id'],
            'content' => base64_encode($feed),
            'branch' => 'main',
        ]);
    }

    $indexPath = '/repos/' . $publicationRepository . '/contents/feeds/index.json?ref=main';
    $indexFile = monitorGithubRequest('GET', $indexPath);
    if (!isset($indexFile['content'], $indexFile['sha']) || !is_string($indexFile['content']) || !is_string($indexFile['sha'])) {
        Response::json(['error' => 'monitor_feed_index_invalid'], 502);
    }
    $indexRaw = base64_decode(str_replace("\n", '', $indexFile['content']), true);
    $feedIndex = is_string($indexRaw) ? json_decode($indexRaw, true) : null;
    if (!is_array($feedIndex) || !is_array($feedIndex['feeds'] ?? null)) {
        Response::json(['error' => 'monitor_feed_index_invalid'], 502);
    }

    $entries = [
        ['topic_id' => $monitor['topic_id'], 'task_type_id' => $monitor['task_type_id'], 'path' => $topicFeedPath],
        monitorFeedIndexEntry($monitor),
    ];
    $changed = false;
    foreach ($entries as $entry) {
        $found = false;
        foreach ($feedIndex['feeds'] as $existingEntry) {
            if (!is_array($existingEntry)) continue;
            $sameFeed = isset($entry['monitor_id'])
                ? (($existingEntry['monitor_id'] ?? null) === $entry['monitor_id'])
                : (!isset($existingEntry['monitor_id'])
                    && ($existingEntry['topic_id'] ?? null) === $entry['topic_id']
                    && ($existingEntry['task_type_id'] ?? null) === $entry['task_type_id']);
            if ($sameFeed) {
                if (($existingEntry['path'] ?? null) !== $entry['path']) {
                    Response::json(['error' => 'monitor_feed_index_conflict'], 409);
                }
                $found = true;
                break;
            }
        }
        if (!$found) {
            $feedIndex['feeds'][] = $entry;
            $changed = true;
        }
    }
    if ($changed) {
        $feedIndex['generated_at'] = date(DATE_ATOM);
        monitorGithubRequest('PUT', '/repos/' . $publicationRepository . '/contents/feeds/index.json', [
            'message' => 'Register shared and monitor feeds for ' . $monitor['monitor_id'],
            'content' => base64_encode(json_encode($feedIndex, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"),
            'sha' => $indexFile['sha'],
            'branch' => 'main',
        ]);
    }
}

function monitorQueueRead(): array
{
    [, $repository] = monitorRepositorySettings();
    $queueFile = monitorGithubRequest('GET', '/repos/' . $repository . '/contents/tasks/task-queue.json?ref=main');
    if (!isset($queueFile['content']) || !is_string($queueFile['content'])) {
        Response::json(['error' => 'monitor_task_queue_unavailable'], 502);
    }
    $queueRaw = base64_decode(str_replace("\n", '', $queueFile['content']), true);
    $queue = is_string($queueRaw) ? json_decode($queueRaw, true) : null;
    if (!is_array($queue) || !array_is_list($queue)) {
        Response::json(['error' => 'monitor_task_queue_invalid'], 502);
    }
    return [$queue, $queueFile['sha'] ?? null, $repository];
}

function monitorQueuePositions(array $queue): array
{
    $positions = [];
    foreach ($queue as $index => $task) {
        if (is_array($task) && is_string($task['monitor_id'] ?? null) && !isset($positions[$task['monitor_id']])) {
            $positions[$task['monitor_id']] = $index + 1;
        }
    }
    return $positions;
}

function monitorCurrentTaskId(): ?string
{
    [, $repository] = monitorRepositorySettings();
    $file = monitorGithubRequest('GET', '/repos/' . $repository . '/contents/tasks/current-task.json?ref=main');
    if (!isset($file['content']) || !is_string($file['content'])) {
        Response::json(['error' => 'monitor_current_task_unavailable'], 502);
    }
    $raw = base64_decode(str_replace("\n", '', $file['content']), true);
    $task = is_string($raw) ? json_decode($raw, true) : null;
    if (!is_array($task) || !is_string($task['monitor_id'] ?? null)) {
        return null;
    }
    return $task['monitor_id'];
}

function monitorQueuePrepend(array $monitor): array
{
    [$queue, $queueSha, $repository] = monitorQueueRead();
    if (!is_string($queueSha) || $queueSha === '') {
        Response::json(['error' => 'monitor_task_queue_unavailable'], 502);
    }
    if (isset($queue[0]) && is_array($queue[0])
        && ($queue[0]['monitor_id'] ?? null) === $monitor['monitor_id']) {
        return ['queued' => true, 'queue_position' => 1, 'unchanged' => true];
    }
    $queue = array_values(array_filter($queue, static function ($task) use ($monitor) {
        return !is_array($task) || ($task['monitor_id'] ?? null) !== $monitor['monitor_id'];
    }));
    array_unshift($queue, [
        'monitor_id' => $monitor['monitor_id'],
        'topic_id' => $monitor['topic_id'],
        'task_type_id' => $monitor['task_type_id'],
        'profiles' => $monitor['profiles'],
        'period_start' => $monitor['initial_period_start'] ?? null,
    ]);
    $result = monitorGithubRequest('PUT', '/repos/' . $repository . '/contents/tasks/task-queue.json', [
        'message' => 'Move monitor task to queue first: ' . $monitor['monitor_id'],
        'content' => base64_encode(json_encode($queue, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"),
        'sha' => $queueSha,
        'branch' => 'main',
    ]);
    return ['queued' => true, 'queue_position' => 1, 'commit' => $result['commit']['sha'] ?? null];
}

function monitorAllowedIds(string $directory): array
{
    [, $repository] = monitorRepositorySettings();
    $entries = monitorGithubRequest(
        'GET',
        '/repos/' . $repository . '/contents/instructions/' . $directory . '?ref=main'
    );
    if (!is_array($entries) || !array_is_list($entries)) {
        Response::json(['error' => 'monitor_options_unavailable'], 502);
    }
    $ids = [];
    foreach ($entries as $entry) {
        if (!is_array($entry) || ($entry['type'] ?? null) !== 'file'
            || !is_string($entry['name'] ?? null)
            || !preg_match('/^([a-z0-9]+(?:-[a-z0-9]+)*)\\.md$/D', $entry['name'], $match)) {
            continue;
        }
        $ids[] = $match[1];
    }
    sort($ids, SORT_STRING);
    if (!$ids) Response::json(['error' => 'monitor_options_empty'], 502);
    return $ids;
}

function monitorAllowedOptions(): array
{
    $privateRoot = privateApplicationRoot() . '/private/';
    $readLabels = static function (string $file) use ($privateRoot): array {
        $raw = @file_get_contents($privateRoot . $file);
        $labels = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($labels) ? $labels : [];
    };
    return [
        'topics' => monitorAllowedIds('topics'),
        'task_types' => monitorAllowedIds('task-types'),
        'profiles' => monitorAllowedIds('profiles'),
        'topic_labels' => $readLabels('topics.json'),
        'task_type_labels' => $readLabels('task-types.json'),
        'profile_labels' => $readLabels('profiles.json'),
    ];
}

if ($route === '/v1/monitor-options' && $method === 'GET') {
    requireUser($pdo, 'tasks.edit');
    Response::json(monitorAllowedOptions());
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
    $queuePositions = $canEdit ? monitorQueuePositions(monitorQueueRead()[0]) : [];
    $currentTaskMonitorId = $canEdit ? monitorCurrentTaskId() : null;
    Response::json(['monitors' => $registry['monitors'], 'can_edit' => $canEdit,
        'queue_positions' => $queuePositions, 'current_task_monitor_id' => $currentTaskMonitorId,
        'queue_available' => $canEdit]);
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
    $allowedOptions = monitorAllowedOptions();
    if (!in_array($topicId, $allowedOptions['topics'], true)
        || !in_array($taskTypeId, $allowedOptions['task_types'], true)
        || array_diff($profiles, $allowedOptions['profiles'])) {
        Response::json(['error' => 'monitor_option_not_allowed'], 422);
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
    $feedDescriptionInput = $body['feed_description'] ?? '';
    if (!is_string($feedDescriptionInput)) Response::json(['error' => 'invalid_feed_description'], 422);
    $feedDescription = trim($feedDescriptionInput);
    if (strlen($feedDescription) > 500) Response::json(['error' => 'invalid_feed_description'], 422);
    if ($feedDescription !== '') $monitor['feed_description'] = $feedDescription;
    // Provision the feed and register it in the publication index before exposing the monitor.
    monitorPublicationEnsureFeed($monitor);
    $registry['monitors'][] = $monitor;
    $commit = monitorRegistryWrite($registry, (string) $sha, $repository, 'Add monitor ' . $monitorId);
        audit($pdo, (int) $actor['user_id'], 'monitor.create', 'monitor', $monitorId, ['commit' => $commit]);
    Response::json(['monitor' => $monitor, 'commit' => $commit], 201);
}

if (preg_match('#^/v1/monitors/([a-z0-9_-]{1,80})/queue-remove$#D', $route, $matches)
    && $method === 'POST') {
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $monitorId = $matches[1];
    [$registry] = monitorRegistryRead();
    $exists = false;
    foreach ($registry['monitors'] as $entry) {
        if ($entry['monitor_id'] === $monitorId) { $exists = true; break; }
    }
    if (!$exists) Response::json(['error' => 'monitor_not_found'], 404);
    [$queue, $queueSha, $repository] = monitorQueueRead();
    $remaining = array_values(array_filter($queue, static function ($task) use ($monitorId) {
        return !is_array($task) || ($task['monitor_id'] ?? null) !== $monitorId;
    }));
    $removed = count($queue) - count($remaining);
    if ($removed === 0) {
        Response::json(['monitor_id' => $monitorId, 'removed' => 0, 'queue_positions' => monitorQueuePositions($queue)]);
    }
    if (!is_string($queueSha) || $queueSha === '') {
        Response::json(['error' => 'monitor_task_queue_unavailable'], 502);
    }
    $result = monitorGithubRequest('PUT', '/repos/' . $repository . '/contents/tasks/task-queue.json', [
        'message' => 'Remove monitor task from queue: ' . $monitorId,
        'content' => base64_encode(json_encode($remaining, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n"),
        'sha' => $queueSha,
        'branch' => 'main',
    ]);
    $queueResult = ['removed' => $removed, 'queue_positions' => monitorQueuePositions($remaining),
        'commit' => $result['commit']['sha'] ?? null];
    audit($pdo, (int) $actor['user_id'], 'monitor.queue_remove', 'monitor', $monitorId, $queueResult);
    Response::json(['monitor_id' => $monitorId] + $queueResult);
}

if (preg_match('#^/v1/monitors/([a-z0-9_-]{1,80})/queue-first$#D', $route, $matches)
    && $method === 'POST') {
    $actor = requireUser($pdo, 'tasks.edit');
    requireWriteCsrf($actor);
    $monitorId = $matches[1];
    [$registry] = monitorRegistryRead();
    $monitor = null;
    foreach ($registry['monitors'] as $entry) {
        if ($entry['monitor_id'] === $monitorId) { $monitor = $entry; break; }
    }
    if ($monitor === null) Response::json(['error' => 'monitor_not_found'], 404);
    $queueResult = monitorQueuePrepend($monitor);
    audit($pdo, (int) $actor['user_id'], 'monitor.queue_first', 'monitor', $monitorId, $queueResult);
    Response::json(['monitor_id' => $monitorId] + $queueResult);
}

if (preg_match('#^/v1/monitors/([a-z0-9_-]{1,80})$#D', $route, $matches)
    && in_array($method, ['POST', 'PUT', 'PATCH'], true)) {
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
    $isActiveChange = array_key_exists('active', $body)
        && !array_key_exists('display_name', $body) && !array_key_exists('profiles', $body);
    if ($isActiveChange || $method === 'PATCH') {
        if (!is_bool($body['active'] ?? null)) Response::json(['error' => 'active_must_be_boolean'], 422);
        $registry['monitors'][$index]['active'] = $body['active'];
        $action = $body['active'] ? 'monitor.activate' : 'monitor.deactivate';
        $message = ($body['active'] ? 'Activate monitor ' : 'Deactivate monitor ') . $monitorId;
    } else {
        $displayName = trim((string) ($body['display_name'] ?? ''));
        $profiles = monitorInputProfiles($body['profiles'] ?? null);
        if ($displayName === '' || strlen($displayName) > 160 || $profiles === null) {
            Response::json(['error' => 'invalid_monitor_update'], 422);
        }
        $registry['monitors'][$index]['display_name'] = $displayName;
        $registry['monitors'][$index]['profiles'] = $profiles;
        $action = 'monitor.update';
        $message = 'Update monitor ' . $monitorId;
    }
    $commit = monitorRegistryWrite($registry, (string) $sha, $repository, $message);
    audit($pdo, (int) $actor['user_id'], $action, 'monitor', $monitorId, ['commit' => $commit]);
    Response::json(['monitor' => $registry['monitors'][$index], 'commit' => $commit]);
}

// Instruction documents are stored in the core repository, not the UI repository.
$instructionKinds = [
    'topics' => ['directory' => 'topics', 'id' => 'topic_id'],
    'task-types' => ['directory' => 'task-types', 'id' => 'task_type_id'],
    'profiles' => ['directory' => 'profiles', 'id' => 'profile_id'],
];
if (preg_match('#^/v1/(topics|task-types|profiles)(?:/([a-z0-9]+(?:-[a-z0-9]+)*))?$#D', $route, $m)) {
    $kind = $m[1];
    $id = $m[2] ?? null;
    $definition = $instructionKinds[$kind];
    $actor = requireUser($pdo, 'tasks.edit');
    [, $repo] = monitorRepositorySettings();
    $directory = '/repos/' . $repo . '/contents/instructions/' . $definition['directory'];
    if ($id === null && $method === 'GET') {
        $entries = monitorGithubRequest('GET', $directory . '?ref=main');
        $items = [];
        foreach ($entries as $entry) {
            if (($entry['type'] ?? '') === 'file' && preg_match('/^([a-z0-9]+(?:-[a-z0-9]+)*)\\.md$/D', $entry['name'] ?? '', $match)) {
                $items[] = [$definition['id'] => $match[1]];
            }
        }
        Response::json([str_replace('-', '_', $kind) => $items]);
    }
    if ($id !== null && in_array($method, ['GET', 'PUT', 'POST'], true)) {
        if (strlen($id) > 100) Response::json(['error' => 'invalid_instruction_id'], 422);
        $path = $directory . '/' . $id . '.md';
        if ($method === 'GET') {
            $file = monitorGithubRequest('GET', $path . '?ref=main');
            $content = base64_decode(str_replace("\n", '', $file['content'] ?? ''), true);
            if (!is_string($content)) Response::json(['error' => 'invalid_instruction'], 502);
            Response::json([$definition['id'] => $id, 'content' => $content, 'sha' => $file['sha'] ?? null]);
        }
        requireWriteCsrf($actor);
        $body = Response::body();
        $content = $body['content'] ?? null;
        if (!is_string($content) || trim($content) === '' || strlen($content) > 200000) {
            Response::json(['error' => 'invalid_instruction_content'], 422);
        }
        // POST is used for both create and update so the hosting layer never
        // needs to pass PUT through to PHP. A SHA identifies an update and
        // prevents overwriting a file changed since it was loaded.
        $isUpdate = $method === 'PUT' || ($method === 'POST' && array_key_exists('sha', $body));
        $payload = ['message' => ($isUpdate ? 'Update' : 'Create') . ' ' . $kind . ' ' . $id,
            'content' => base64_encode($content), 'branch' => 'main'];
        if ($isUpdate) {
            if (!is_string($body['sha'] ?? null) || !preg_match('/^[a-f0-9]{40}$/D', $body['sha'])) {
                Response::json(['error' => 'invalid_instruction_sha'], 422);
            }
            $payload['sha'] = $body['sha'];
        }
        $result = monitorGithubRequest('PUT', $path, $payload);
        audit($pdo, (int) $actor['user_id'], 'instruction.' . ($isUpdate ? 'update' : 'create'), $kind, $id);
        Response::json([$definition['id'] => $id, 'sha' => $result['content']['sha'] ?? null], $isUpdate ? 200 : 201);
    }
}
