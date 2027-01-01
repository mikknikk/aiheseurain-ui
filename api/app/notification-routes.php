<?php
declare(strict_types=1);
// Included by the API router. Rules are shared across the installation.

function notificationWebhookConfig(): array
{
    // Resolve the shared config directory from the deployed API source location.
    $root = dirname(__DIR__, 2);
    $path = $root . DIRECTORY_SEPARATOR . 'config' . DIRECTORY_SEPARATOR . 'notifications.local.json';
    if (!is_file($path)) {
        Response::json(['error' => 'notification_config_unavailable'], 503);
    }
    $config = json_decode((string) file_get_contents($path), true);
    $webhooks = is_array($config) ? ($config['discord_webhooks'] ?? null) : null;
    if (!is_array($webhooks)) {
        Response::json(['error' => 'notification_config_invalid'], 503);
    }
    return $webhooks;
}


function notificationTemplateDefaults(): array
{
    return [
        'bingo-event-fulfilled' => "**Havaittu uusi tapahtuma**\\n**Ennusteen alkuperäinen teksti:** {{statement}}\\n**Lopullinen tapahtuma-aika:** {{fulfillment.occurred_at_display}}{{#fulfillment.occurred_at_precision}} ({{fulfillment.occurred_at_precision}}){{/fulfillment.occurred_at_precision}}\\n**Lopullisen tapahtuman lähteet:**\\n{{#fulfillment.sources}}- [{{title}}]({{url}})\\n{{/fulfillment.sources}}",
        'publication-created' => "**{{title}}**\n{{#description}}{{description}}\n{{/description}}**Aihe:** {{topic_id}} · **Tehtävätyyppi:** {{task_type_id}}\n{{#published_at_fi}}**Julkaistu:** {{published_at_fi}}\n{{/published_at_fi}}{{#author}}**Tekijä:** {{author}}\n{{/author}}{{#creator}}**Laatija:** {{creator}}\n{{/creator}}{{#profiles_text}}**Profiilit:** {{profiles_text}}\n{{/profiles_text}}{{#categories_text}}**Kategoriat:** {{categories_text}}\n{{/categories_text}}{{#link}}[Avaa julkaisu]({{link}})\n{{/link}}{{#reader_url}}[Avaa julkaisu Lukijassa]({{reader_url}}){{/reader_url}}\n{{#enclosures}}**Liite:** {{url}}{{#type}} ({{type}}){{/type}}{{#length}} · {{length}} tavua{{/length}}\n{{/enclosures}}{{#metadata_fields}}- **{{name}}:** {{value}}\n{{/metadata_fields}}",
        'tv-broadcast-created' => "**TV-esitykset ja suoratoistosisällöt**\n{{#programs}}**{{title}}**\n{{#program.letterboxd_url}}[Letterboxd]({{program.letterboxd_url}}) · {{/program.letterboxd_url}}{{#program.tmdb_url}}[TMDB]({{program.tmdb_url}}) · {{/program.tmdb_url}}{{#program.imdb_url}}[IMDb]({{program.imdb_url}}){{/program.imdb_url}}\n{{#episodes}}- {{#broadcast}}{{date}}{{#time}} klo {{time}}{{/time}}{{#channel.name}} – *{{channel.name}}*{{/channel.name}}{{#episode}} · {{episode}}{{/episode}}{{#urls.broadcast}} · [Ohjelmatiedot]({{urls.broadcast}}){{/urls.broadcast}}{{/broadcast}}{{#streaming}}*{{service.name}}*{{#episode}} · {{episode}}{{/episode}}{{#available_from_display}} · Saataville: {{available_from_display}}{{/available_from_display}}{{#available_until_display}} · Poistuu: {{available_until_display}}{{/available_until_display}}{{#urls.program}} · [Ohjelmasivu]({{urls.program}}){{/urls.program}}{{#urls.streaming}} · [Katso]({{urls.streaming}}){{/urls.streaming}}{{/streaming}}\n{{/episodes}}{{/programs}}",
        'screening-created' => "**Uusia elokuvanäytöksiä**\n{{#movies}}**{{title}}**\n{{#cities}}*{{name}}*\n{{#screenings}}- {{date}}{{#time}} klo {{time}}{{/time}} – {{venue_name}}{{#room}}, {{room}}{{/room}}\n{{/screenings}}{{/cities}}{{/movies}}",
        'movie-first-screening' => "**Uusi elokuva: {{film.title}}**\n{{screening.date}}{{#screening.time}} klo {{screening.time}}{{/screening.time}} – {{venue.name}}, {{venue.city}}{{#screening.room}}, {{screening.room}}{{/screening.room}}",
        'screening-cancelled' => "**Näytös peruttu: {{film.title}}**\n{{screening.date}}{{#screening.time}} klo {{screening.time}}{{/screening.time}} – {{venue.name}}, {{venue.city}}{{#screening.room}}, {{screening.room}}{{/screening.room}}\n{{#screening.urls.screening}}{{screening.urls.screening}}{{/screening.urls.screening}}",
        'screening-unconfirmed' => "**Näytöksen tila muuttui vahvistamattomaksi: {{film.title}}**\n{{screening.date}}{{#screening.time}} klo {{screening.time}}{{/screening.time}} – {{venue.name}}, {{venue.city}}{{#screening.room}}, {{screening.room}}{{/screening.room}}\nNäytöksen järjestämistä ei ole tällä hetkellä vahvistettu. Tarkista tiedot järjestäjän sivulta.",
    ];
}

if ($route === '/v1/notifications/templates' && in_array($method, ['GET', 'POST', 'PUT'], true)) {
    $user = requireUser($pdo, 'system.manage');
    $defaults = notificationTemplateDefaults();
    if ($method === 'GET') {
        $stored = $pdo->query('SELECT event_type, template FROM notification_templates')->fetchAll();
        $templates = $defaults;
        foreach ($stored as $row) {
            if (array_key_exists($row['event_type'], $templates)) {
                $template = $row['template'];
                // Replace only the untouched previous built-in TV broadcast template;
                // preserve administrator customizations.
                $legacyTvBroadcast = "**Uusia TV-esityksiä**\n{{#programs}}**{{title}}**\n{{#broadcasts}}- {{broadcast.date}}{{#broadcast.time}} klo {{broadcast.time}}{{/broadcast.time}}{{#channel.name}} – {{channel.name}}{{/channel.name}}{{#broadcast.episode}} · {{broadcast.episode}}{{/broadcast.episode}}{{#broadcast.urls.broadcast}} · {{broadcast.urls.broadcast}}{{/broadcast/urls.broadcast}}\n{{/broadcasts}}{{/programs}}";
                $legacyTvBroadcastMarkdown = "**Uusia TV-esityksiä**\n{{#programs}}**{{title}}**\n{{#broadcasts}}- {{broadcast.date}}{{#broadcast.time}} klo {{broadcast.time}}{{/broadcast.time}}{{#channel.name}} – *{{channel.name}}*{{/channel.name}}{{#broadcast.episode}} · {{broadcast.episode}}{{/broadcast.episode}}{{#broadcast.urls.broadcast}} · [Ohjelmatiedot]({{broadcast.urls.broadcast}}){{/broadcast.urls.broadcast}}\n{{/broadcasts}}{{/programs}}";
                $legacyCombinedTvDefault = "**TV-esitykset ja suoratoistosisällöt**\n{{#programs}}**{{title}}**\n{{#broadcasts}}- {{broadcast.date}}{{#broadcast.time}} klo {{broadcast.time}}{{/broadcast.time}}{{#channel.name}} – *{{channel.name}}*{{/channel.name}}{{#broadcast.episode}} · {{broadcast.episode}}{{/broadcast.episode}}{{#broadcast.urls.broadcast}} · [Ohjelmatiedot]({{broadcast.urls.broadcast}}){{/broadcast/urls.broadcast}}\n{{/broadcasts}}{{#streaming_items}}- *{{service.name}}*{{#streaming.episode}} · {{streaming.episode}}{{/streaming.episode}}{{#streaming.available_from_display}} · Saataville: {{streaming.available_from_display}}{{/streaming.available_from_display}}{{#streaming.available_until_display}} · Poistuu: {{streaming.available_until_display}}{{/streaming.available_until_display}}{{#streaming.urls.program}} · [Ohjelmasivu]({{streaming.urls.program}}){{/streaming.urls.program}}{{#streaming.urls.streaming}} · [Katso]({{streaming.urls.streaming}}){{/streaming.urls.streaming}}\n{{/streaming_items}}{{/programs}}";
                $legacyMarkdownCombinedTvDefault = "# Uusia TV-esityksiä\n{{#programs}}## {{title}}\n{{#broadcasts}}- {{broadcast.date}}{{#broadcast.time}} klo {{broadcast.time}}{{/broadcast.time}}{{#channel.name}} – *{{channel.name}}*{{/channel.name}}{{#broadcast.episode}} · {{broadcast.episode}}{{/broadcast.episode}}{{#broadcast.urls.broadcast}} · [Ohjelmatiedot]({{broadcast.urls.broadcast}}){{/broadcast/urls.broadcast}}\n{{/broadcasts}}{{#streaming_items}}- *{{service.name}}*{{#streaming.episode}} · {{streaming.episode}}{{/streaming.episode}}{{#streaming.available_from_display}} · Saataville: {{streaming.available_from_display}}{{/streaming.available_from_display}}{{#streaming.available_until_display}} · Poistuu: {{streaming.available_until_display}}{{/streaming.available_until_display}}{{#streaming.urls.program}} · [Ohjelmasivu]({{streaming.urls.program}}){{/streaming.urls.program}}{{#streaming.urls.streaming}} · [Katso]({{streaming.urls.streaming}}){{/streaming.urls.streaming}}\n{{/streaming_items}}{{/programs}}";
                $legacyEpisodeTvDefault = "# Uusia TV-esityksiä\n{{#programs}}## {{title}}\n{{#program.letterboxd_url}}[Letterboxd]({{program.letterboxd_url}}) · {{/program.letterboxd_url}}{{#program.tmdb_url}}[TMDB]({{program.tmdb_url}}) · {{/program.tmdb_url}}{{#program.imdb_url}}[IMDb]({{program.imdb_url}}){{/program.imdb_url}}\n{{#broadcasts}}- {{broadcast.date}}{{#broadcast.time}} klo {{broadcast.time}}{{/broadcast.time}}{{#channel.name}} – *{{channel.name}}*{{/channel.name}}{{#broadcast.episode}} · {{broadcast.episode}}{{/broadcast.episode}}{{#broadcast.urls.broadcast}} · [Ohjelmatiedot]({{broadcast.urls.broadcast}}){{/broadcast/urls.broadcast}}\n{{/broadcasts}}{{#streaming_items}}- *{{service.name}}*{{#streaming.episode}} · {{streaming.episode}}{{/streaming.episode}}{{#streaming.available_from_display}} · Saataville: {{streaming.available_from_display}}{{/streaming.available_from_display}}{{#streaming.available_until_display}} · Poistuu: {{streaming.available_until_display}}{{/streaming.available_until_display}}{{#streaming.urls.program}} · [Ohjelmasivu]({{streaming.urls.program}}){{/streaming.urls.program}}{{#streaming.urls.streaming}} · [Katso]({{streaming.urls.streaming}}){{/streaming.urls.streaming}}\n{{/streaming_items}}{{/programs}}";
                if ($row['event_type'] === 'tv-broadcast-created' && ($template === $legacyTvBroadcast || $template === $legacyTvBroadcastMarkdown || $template === $legacyCombinedTvDefault || $template === $legacyMarkdownCombinedTvDefault || $template === $legacyEpisodeTvDefault)) {
                    continue;
                }
                if ($row['event_type'] === 'publication-created') {
                    $template = str_replace(
                        '[Avaa Lukija](https://aiheseurain.mikko.click/lukija/)',
                        '{{#reader_url}}[Avaa julkaisu Lukijassa]({{reader_url}}){{/reader_url}}',
                        $template
                    );
                }
                $templates[$row['event_type']] = $template;
            }
        }
        Response::json(['templates' => $templates, 'defaults' => $defaults]);
    }
    requireWriteCsrf($user);
    $body = Response::body();
    $kind = $body['event_type'] ?? '';
    $template = $body['template'] ?? null;
    if (!array_key_exists($kind, $defaults) || !is_string($template) || strlen($template) > 10000) {
        Response::json(['error' => 'invalid_notification_template'], 422);
    }
    if ($template === $defaults[$kind]) {
        $stmt = $pdo->prepare('DELETE FROM notification_templates WHERE event_type=?');
        $stmt->execute([$kind]);
    } else {
        $stmt = $pdo->prepare('INSERT OR REPLACE INTO notification_templates(event_type,template,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)');
        $stmt->execute([$kind, $template]);
    }
    Response::json(['status' => 'ok']);
}

if ($route === '/v1/notifications/webhooks' && $method === 'GET') {
    requireUser($pdo, 'system.manage');
    $webhooks = notificationWebhookConfig();
    $identifiers = [];
    foreach ($webhooks as $identifier => $url) {
        if (is_string($identifier) && preg_match('/^[a-z0-9_-]{1,64}$/D', $identifier)
            && is_string($url) && $url !== '') {
            $identifiers[] = $identifier;
        }
    }
    sort($identifiers, SORT_NATURAL | SORT_FLAG_CASE);
    Response::json(['webhooks' => $identifiers]);
}

if ($route === '/v1/notifications/rules' && in_array($method, ['GET', 'POST', 'DELETE'], true)) {
    $user = requireUser($pdo, 'system.manage');
    if ($method === 'GET') {
        $rows = $pdo->query('SELECT id, enabled, event_type, topic_id, channel, publication_after, screening_after, monitor_id FROM notification_rules ORDER BY id')->fetchAll();
        Response::json(['rules' => $rows]);
    }
    requireWriteCsrf($user);
    $body = Response::body();
    if ($method === 'DELETE' || ($method === 'POST' && ($body['action'] ?? '') === 'delete')) {
        $id = $body['id'] ?? null;
        if (!is_int($id) || $id < 1) Response::json(['error' => 'invalid_id'], 422);
        $stmt = $pdo->prepare('DELETE FROM notification_rules WHERE id=?');
        $stmt->execute([$id]);
        if (!$stmt->rowCount()) Response::json(['error' => 'rule_not_found'], 404);
        Response::json(['id' => $id, 'deleted' => true]);
    }
    $kind = $body['event_type'] ?? '';
    $channel = $body['channel'] ?? '';
    $topic = $body['topic_id'] ?? null;
    $monitor = $body['monitor_id'] ?? null;
    $webhooks = notificationWebhookConfig();
    $channelName = is_string($channel) && str_starts_with($channel, 'discord:')
        ? substr($channel, strlen('discord:'))
        : '';
    $configured = isset($webhooks[$channelName]) && is_string($webhooks[$channelName]) && $webhooks[$channelName] !== '';
    if (!in_array($kind, ['publication-created','tv-broadcast-created','screening-created','movie-first-screening','screening-cancelled','screening-unconfirmed','bingo-event-fulfilled'], true)
        || !$configured
        || !preg_match('/^[a-z0-9_-]{1,64}$/D', $channelName)
        || ($topic !== null && (!is_string($topic) || !preg_match('/^[a-z0-9_-]{1,100}$/', $topic)))
        || ($monitor !== null && (!is_string($monitor) || !preg_match('/^[a-z0-9]+(?:[_-][a-z0-9]+)*$/D', $monitor) || strlen($monitor) > 80))
        || !is_bool($body['enabled'] ?? null)) {
        Response::json(['error' => 'invalid_notification_rule'], 422);
    }
    $id = $body['id'] ?? null;
    if ($id !== null && (!is_int($id) || $id < 1)) Response::json(['error' => 'invalid_id'], 422);
    $publicationAfter = $body['publication_after'] ?? null;
    $screeningAfter = $body['screening_after'] ?? null;
    foreach ([$publicationAfter, $screeningAfter] as $cutoff) {
        if ($cutoff !== null && (!is_string($cutoff) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/D', $cutoff))) Response::json(['error' => 'invalid_notification_cutoff'], 422);
    }
    $values = [(int) $body['enabled'], $kind, $topic, 'discord:' . $channelName, $publicationAfter, $screeningAfter, $monitor];
    if ($id === null) {
        $pdo->prepare('INSERT INTO notification_rules(enabled,event_type,topic_id,channel,publication_after,screening_after,monitor_id) VALUES (?,?,?,?,?,?,?)')->execute($values);
        $id = (int) $pdo->lastInsertId();
    } else {
        $values[] = $id;
        $stmt = $pdo->prepare('UPDATE notification_rules SET enabled=?,event_type=?,topic_id=?,channel=?,publication_after=?,screening_after=?,monitor_id=? WHERE id=?');
        $stmt->execute($values);
        if (!$stmt->rowCount()) Response::json(['error' => 'rule_not_found'], 404);
    }
    Response::json(['id' => $id]);
}


if ($route === '/v1/notifications/messages' && $method === 'GET') {
    requireUser($pdo, 'system.manage');
    $rows = $pdo->query("SELECT id,event_type,channel,topic_id,content,status,queue_ids,created_at,sent_at,attempts FROM notification_messages ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'test' THEN 1 WHEN 'failed' THEN 2 ELSE 3 END, COALESCE(sent_at,created_at) DESC, id DESC")->fetchAll();
    foreach ($rows as &$row) {
        $ids = json_decode((string) $row['queue_ids'], true);
        $row['event_count'] = is_array($ids) ? count($ids) : 0;
        unset($row['queue_ids']);
    }
    unset($row);
    Response::json(['messages' => $rows]);
}

if ($route === '/v1/notifications/queue' && $method === 'GET') {
    requireUser($pdo, 'system.manage');
    $rows = $pdo->query("SELECT id,event_key,channel,payload,status,attempts,created_at FROM notification_queue ORDER BY id DESC")->fetchAll();
    foreach ($rows as &$row) {
        $row['payload'] = json_decode((string) $row['payload'], true);
    }
    unset($row);
    Response::json(['notifications' => $rows]);
}

if ($route === '/v1/notifications/messages/retry' && $method === 'POST') {
    $user = requireUser($pdo, 'system.manage');
    requireWriteCsrf($user);
    $body = Response::body();
    $id = $body['id'] ?? null;
    if (!is_int($id) || $id < 1) Response::json(['error' => 'invalid_id'], 422);
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $stmt = $pdo->prepare("SELECT queue_ids FROM notification_messages WHERE id=? AND status IN ('sent','failed','test')");
        $stmt->execute([$id]);
        $row = $stmt->fetch();
        if (!$row) {
            $pdo->exec('ROLLBACK');
            Response::json(['error' => 'message_not_found'], 404);
        }
        $ids = json_decode((string) $row['queue_ids'], true);
        if (!is_array($ids) || !$ids) throw new RuntimeException('Invalid message queue IDs');
        $retry = $pdo->prepare("UPDATE notification_queue SET status='pending', attempts=0 WHERE id=?");
        $count = 0;
        foreach ($ids as $queueId) {
            if (!is_int($queueId) || $queueId < 1) throw new RuntimeException('Invalid queue ID');
            $retry->execute([$queueId]);
            $count += $retry->rowCount();
        }
        $pdo->prepare('DELETE FROM notification_messages WHERE id=?')->execute([$id]);
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    Response::json(['retried' => $count]);
}

if ($route === '/v1/notifications/queue/reset' && $method === 'POST') {
    $user = requireUser($pdo, 'system.manage');
    requireWriteCsrf($user);
    // Reset pending deliveries and observation history; retain sent messages.
    $pdo->exec('BEGIN IMMEDIATE');
    try {
        $count = $pdo->exec("DELETE FROM notification_queue WHERE status IN ('pending','test','failed')");
        $pdo->exec("DELETE FROM notification_messages WHERE status IN ('pending','test','failed')");
        $seenDeleted = $pdo->exec('DELETE FROM notification_seen');
        $pdo->exec('COMMIT');
    } catch (Throwable $e) {
        $pdo->exec('ROLLBACK');
        throw $e;
    }
    // Test deliveries are written by the sender to the installation's test directory.
    $testFilesDeleted = 0;
    $testFilesFailed = 0;
    foreach (['test-notifications', 'test_notifications'] as $directory) {
        $path = dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . $directory;
        if (!is_dir($path)) continue;
        foreach (['notification-*.md', 'notification-*.txt', 'notification-*.json'] as $pattern) {
            foreach (glob($path . DIRECTORY_SEPARATOR . $pattern) ?: [] as $file) {
                if (is_file($file) && !is_link($file)) {
                    if (@unlink($file)) $testFilesDeleted++;
                    else $testFilesFailed++;
                }
            }
        }
    }
    Response::json(['deleted' => $count, 'seen_deleted' => $seenDeleted, 'test_files_deleted' => $testFilesDeleted, 'test_files_failed' => $testFilesFailed]);
}
