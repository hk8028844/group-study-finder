<?php
declare(strict_types=1);

/**
 * Server-rendered page for one study group: group.php?id=3
 * Everything that came from a user (titles, locations, names) goes through e() before it is
 * written into the HTML, so a title such as <script>alert(1)</script> is shown as text.
 */

require __DIR__ . '/../src/bootstrap.php';

use Sgf\{ApiException, Auth, Db, Groups};

header('Content-Type: text/html; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");

$favicon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='12' fill='%232f5d50'/%3E%3Ctext x='32' y='43' font-family='Georgia,serif' font-size='30' font-weight='700' text-anchor='middle' fill='%23f5f2ea'%3ESG%3C/text%3E%3C/svg%3E";

/** @param list<string> $body already-encoded HTML */
function page(int $status, string $title, string $heading, string $body, string $favicon): never
{
    http_response_code($status);
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
        '<title>', e($title), ' | Study Group Finder</title>',
        '<link rel="icon" href="', $favicon, '"><link rel="stylesheet" href="style.css"></head><body>',
        '<header class="site-header"><div class="wrap"><p class="brand"><a href="index.html">Study Group Finder</a></p><h1>', e($heading), '</h1></div></header>',
        '<main class="wrap detail">', $body, '</main>',
        '<footer class="site-footer"><div class="wrap"><p><a href="index.html">Back to all study groups</a></p></div></footer>',
        '</body></html>';
    exit;
}

try {
    $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
    $pdo = Db::connect();
    Auth::start(false);
    $group = $id === false || $id === null ? null : Groups::find($pdo, $id, Auth::user($pdo));
} catch (ApiException $error) {
    page($error->status, 'Unavailable', 'Study group unavailable', '<p>' . e($error->getMessage()) . '</p>', $favicon);
} catch (Throwable $error) {
    error_log('[study-group-finder] ' . $error->getMessage());
    page(500, 'Error', 'Something went wrong', '<p>Please try again in a moment.</p>', $favicon);
}

if ($group === null) {
    page(404, 'Not found', 'Study group not found', '<p>This group does not exist or has been deleted.</p>', $favicon);
}

$members = '';
foreach ($group['members'] as $name) {
    $members .= '<li>' . e($name) . '</li>';
}
if ($members === '') {
    $members = '<li>Nobody has joined yet.</li>';
}

$rows = [
    'Course' => $group['course'],
    'When' => $group['day'] . ', ' . $group['time_range'],
    'Mode' => $group['mode'],
    'Where' => $group['location'],
    'Organiser' => $group['organiser'],
    'Seats' => $group['seats_left'] === 0
        ? 'No seats left (' . $group['capacity'] . ' of ' . $group['capacity'] . ' taken)'
        : $group['seats_left'] . ' of ' . $group['capacity'] . ' seats left',
];

$list = '';
foreach ($rows as $label => $value) {
    $list .= '<div><dt>' . e($label) . '</dt><dd>' . e((string) $value) . '</dd></div>';
}

page(
    200,
    $group['title'],
    $group['title'],
    '<dl class="facts">' . $list . '</dl><h2>Members (' . (int) $group['member_count'] . ')</h2><ul class="members">' . $members . '</ul>'
        . '<p class="hint">To join or leave this group, use the buttons on the <a href="index.html">main page</a>.</p>',
    $favicon,
);
