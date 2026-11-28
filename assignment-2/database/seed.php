<?php
declare(strict_types=1);

/**
 * Creates the database and loads the six Assignment 1 sample groups.
 *
 *   php database/seed.php            create tables and seed (does nothing if data already exists)
 *   php database/seed.php --reset    delete the database file and start again
 *
 * No password is stored in this repository. The demo account gets the password in the
 * SGF_DEMO_PASSWORD environment variable, or a random one that is printed once below.
 */

require __DIR__ . '/../src/bootstrap.php';

use Sgf\Db;

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Run this script from the command line.');
}

if (in_array('--reset', $argv, true) && is_file(Db::path())) {
    unlink(Db::path());
}

$pdo = Db::connect(false);
Db::initialise($pdo);

if ((int) $pdo->query('SELECT COUNT(*) FROM study_groups')->fetchColumn() > 0) {
    fwrite(STDOUT, "The database already contains study groups. Run with --reset to rebuild it.\n");
    exit(0);
}

// The same six groups as Assignment 1. The first name in each list is the organiser.
$samples = [
    ['CS 344', 'Web Engineering revision',    'Tuesday',   '16:00', 90,  'On campus', 'SEECS library, table 3',          5, ['Ayesha', 'Bilal']],
    ['SE 315', 'Cloud project planning',      'Tuesday',   '17:00', 60,  'On campus', 'SEECS cafeteria',                 4, ['Sara', 'Usman', 'Zain']],
    ['CS 330', 'OS midterm prep',             'Wednesday', '14:00', 120, 'On campus', 'Room 105',                        3, ['Omar', 'Hira', 'Dawood']],
    ['CS 344', 'JavaScript practice night',   'Thursday',  '20:00', 60,  'Online',    'Google Meet (link in group chat)', 6, ['Hassan']],
    ['MT 331', 'Probability problem solving', 'Friday',    '11:00', 90,  'Online',    'Zoom (link in group chat)',        8, ['Maryam', 'Ali']],
    ['SE 315', 'Exam revision circle',        'Tuesday',   '17:30', 60,  'On campus', 'NUST central library',             5, ['Fatima']],
];

$demoPassword = getenv('SGF_DEMO_PASSWORD') ?: substr(strtr(base64_encode(random_bytes(12)), '+/=', 'xyz'), 0, 12);

Db::transaction($pdo, function () use ($pdo, $samples, $demoPassword): void {
    $insertUser = $pdo->prepare('INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)');
    $userIds = [];

    // Sample members cannot log in: their password is random and thrown away.
    foreach (array_unique(array_merge(...array_column($samples, 8))) as $name) {
        $insertUser->execute([strtolower($name), $name, password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT)]);
        $userIds[$name] = (int) $pdo->lastInsertId();
    }
    $insertUser->execute(['demo', 'Demo Student', password_hash($demoPassword, PASSWORD_DEFAULT)]);

    $insertGroup = $pdo->prepare('INSERT INTO study_groups (owner_id, course, title, day, start_time, duration_minutes, mode, location, capacity)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    $insertMember = $pdo->prepare('INSERT INTO memberships (group_id, user_id) VALUES (?, ?)');

    foreach ($samples as [$course, $title, $day, $time, $duration, $mode, $location, $capacity, $members]) {
        $insertGroup->execute([$userIds[$members[0]], $course, $title, $day, $time, $duration, $mode, $location, $capacity]);
        $groupId = (int) $pdo->lastInsertId();
        foreach ($members as $name) {
            $insertMember->execute([$groupId, $userIds[$name]]);
        }
    }
});

fwrite(STDOUT, "Database created at " . Db::path() . "\n");
fwrite(STDOUT, "Seeded " . count($samples) . " study groups.\n\n");
fwrite(STDOUT, "Demo login (for local testing only)\n  username: demo\n  password: $demoPassword\n");
