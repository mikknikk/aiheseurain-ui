<?php
declare(strict_types=1);
// Included by the API router. Rules are shared across the installation.
if ($route === '/v1/notifications/rules' && in_array($method, ['GET', 'POST'], true)) {
    $user = requireUser($pdo, 'system.manage');
    if ($method === 'GET') {
        $rows = $pdo->query('SELECT id, enabled, event_type, topic_id, channel FROM notification_rules ORDER BY id')->fetchAll();
        Response::json(['rules' => $rows]);
    }
    requireWriteCsrf($user);
    $body = Response::body();
    $kind = $body['event_type'] ?? '';
    $channel = $body['channel'] ?? '';
    $topic = $body['topic_id'] ?? null;
    if (!in_array($kind, ['publication-created','screening-created','movie-first-screening'], true)
        || (!is_string($channel) || !preg_match('/^discord:[a-z0-9_-]{1,64}$/D', $channel))
        || ($topic !== null && (!is_string($topic) || !preg_match('/^[a-z0-9_-]{1,100}$/', $topic)))
        || !is_bool($body['enabled'] ?? null)) {
        Response::json(['error' => 'invalid_notification_rule'], 422);
    }
    $id = $body['id'] ?? null;
    if ($id !== null && (!is_int($id) || $id < 1)) Response::json(['error' => 'invalid_id'], 422);
    $values = [(int) $body['enabled'], $kind, $topic, $channel];
    if ($id === null) {
        $pdo->prepare('INSERT INTO notification_rules(enabled,event_type,topic_id,channel) VALUES (?,?,?,?)')->execute($values);
        $id = (int) $pdo->lastInsertId();
    } else {
        $values[] = $id;
        $stmt = $pdo->prepare('UPDATE notification_rules SET enabled=?,event_type=?,topic_id=?,channel=? WHERE id=?');
        $stmt->execute($values);
        if (!$stmt->rowCount()) Response::json(['error' => 'rule_not_found'], 404);
    }
    Response::json(['id' => $id]);
}
