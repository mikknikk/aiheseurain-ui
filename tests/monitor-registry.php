<?php
declare(strict_types=1);

$route = '/__monitor_registry_test__';
$method = 'GET';
$pdo = null;
require_once __DIR__ . '/../api/app/monitor-routes.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, $message . PHP_EOL);
        exit(1);
    }
}

$valid = [
    'monitor_id' => 'uutiset-aasia_news-report_alueprofiili',
    'topic_id' => 'uutiset-aasia',
    'task_type_id' => 'news-report',
    'display_name' => 'Aasian uutiset',
    'profiles' => ['alueprofiili'],
    'active' => true,
];
check(monitorDefinitionValid($valid), 'A valid monitor definition was rejected.');

$inactive = $valid;
$inactive['active'] = false;
check(monitorDefinitionValid($inactive), 'An inactive monitor definition was rejected.');

$invalidId = $valid;
$invalidId['monitor_id'] = 'Invalid Monitor ID';
check(!monitorDefinitionValid($invalidId), 'An invalid monitor_id was accepted.');

$duplicateProfiles = $valid;
$duplicateProfiles['profiles'] = ['alueprofiili', 'alueprofiili'];
check(!monitorDefinitionValid($duplicateProfiles), 'Duplicate profiles were accepted.');

$missingDisplayName = $valid;
unset($missingDisplayName['display_name']);
check(!monitorDefinitionValid($missingDisplayName), 'A monitor without display_name was accepted.');
$longFeedDescription = $valid;
$longFeedDescription['feed_description'] = str_repeat('x', 501);
check(!monitorDefinitionValid($longFeedDescription), 'An overlong feed description was accepted.');

check(monitorFeedPath('uutiset-aasia_news-report_alueprofiili') === 'monitors/uutiset-aasia_news-report_alueprofiili/feed.xml', 'The monitor feed path is incorrect.');
$emptyFeed = monitorEmptyFeed('Aiheseurain: Testi', 'Kuvaus & lisätieto', 'testi_news-report');
check(strpos($emptyFeed, '<description>Kuvaus &amp; lisätieto</description>') !== false, 'The feed description was not XML-escaped.');
check(strpos($emptyFeed, '<item>') === false, 'A newly provisioned feed should be empty.');
$feedEntry = monitorFeedIndexEntry($valid);
check(($feedEntry['monitor_id'] ?? '') === $valid['monitor_id'] && ($feedEntry['path'] ?? '') === 'monitors/' . $valid['monitor_id'] . '/feed.xml', 'The monitor feed index entry is incorrect.');
$queuePositions = monitorQueuePositions([
    ['monitor_id' => 'uutiset_news-report'],
    ['monitor_id' => 'tolkien_screening-monitor'],
    ['topic_id' => 'no-monitor-id'],
    ['monitor_id' => 'uutiset_news-report'],
]);
check(($queuePositions['uutiset_news-report'] ?? null) === 1, 'The first queue position is incorrect.');
check(($queuePositions['tolkien_screening-monitor'] ?? null) === 2, 'The second queue position is incorrect.');
check(!isset($queuePositions['missing-monitor']), 'A monitor missing from the queue received a position.');


check(monitorInputProfiles([]) === [], 'An empty profile list should be valid.');
check(monitorInputProfiles(['first-profile', 'second-profile']) === ['first-profile', 'second-profile'], 'A valid profile list was changed.');
check(monitorInputProfiles(['first-profile', 'first-profile']) === null, 'Duplicate input profiles were accepted.');
check(monitorInputProfiles(['Invalid Profile']) === null, 'An invalid profile ID was accepted.');

check(monitorGithubFailureCode(0, [], false) === 'monitor_github_connection_failed', 'A transport failure was not classified.');
check(monitorGithubFailureCode(401, [], true) === 'monitor_github_auth_failed', 'An invalid GitHub token was not classified.');
check(monitorGithubFailureCode(403, [], true) === 'monitor_github_permission_denied', 'A permission failure was not classified.');
check(monitorGithubFailureCode(403, ['x-ratelimit-remaining' => '0'], true) === 'monitor_github_rate_limited', 'A primary rate limit was not classified.');
check(monitorGithubFailureCode(404, [], true) === 'monitor_github_resource_not_found', 'A missing GitHub resource was not classified.');
check(monitorGithubFailureCode(409, [], true) === 'monitor_registry_conflict', 'A registry conflict was not classified.');
check(monitorGithubFailureCode(422, [], true) === 'monitor_github_validation_failed', 'A GitHub validation error was not classified.');
check(monitorGithubFailureCode(429, [], true) === 'monitor_github_rate_limited', 'An HTTP 429 was not classified.');
check(monitorGithubFailureCode(503, [], true) === 'monitor_github_service_unavailable', 'A GitHub service failure was not classified.');
check(monitorGithubFailureCode(200, [], false) === 'monitor_github_invalid_response', 'An invalid successful response was not classified.');
check(monitorGithubFailureCode(200, [], true) === '', 'A successful GitHub response was classified as a failure.');

echo "Monitor registry validation tests passed." . PHP_EOL;
