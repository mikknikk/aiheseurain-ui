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

check(monitorInputProfiles([]) === [], 'An empty profile list should be valid.');
check(monitorInputProfiles(['first-profile', 'second-profile']) === ['first-profile', 'second-profile'], 'A valid profile list was changed.');
check(monitorInputProfiles(['first-profile', 'first-profile']) === null, 'Duplicate input profiles were accepted.');
check(monitorInputProfiles(['Invalid Profile']) === null, 'An invalid profile ID was accepted.');

echo "Monitor registry validation tests passed." . PHP_EOL;
