<?php
declare(strict_types=1);

/*
 * Copy this file to /home/aiheseurain/aiheseurain/api/config.local.php.
 * Keep config.local.php outside version control and outside public/.
 */
return [
    'database_path' => '/home/aiheseurain/aiheseurain/data/database.sqlite3',
    'app_key' => 'REPLACE_WITH_AT_LEAST_32_RANDOM_SECRET_CHARACTERS',
    // Fine-grained GitHub token: Contents read/write on all three configured repositories.
    'github_repository' => 'mikknikk/aiheseurain',
    'github_publications_repository' => 'mikknikk/aiheseurain-publications',
    'github_ui_repository' => 'mikknikk/aiheseurain-ui',
    'github_token' => 'REPLACE_WITH_GITHUB_CONTENTS_TOKEN',
];
