<?php
declare(strict_types=1);

/**
 * Joining and leaving a group.
 *   POST   api/membership.php?group_id=3   join   (log in + CSRF token)
 *   DELETE api/membership.php?group_id=3   leave
 */

require __DIR__ . '/../../src/bootstrap.php';

use Sgf\{ApiException, Auth, Db, Groups, Http};

Http::boot();
$method = Http::method('POST', 'DELETE');
$groupId = Http::idParam('group_id') ?? throw new ApiException(400, 'bad_request', 'The "group_id" value is required.');

$pdo = Db::connect();
Auth::start();
Http::requireCsrf();
$user = Auth::requireUser($pdo);

$group = $method === 'POST' ? Groups::join($pdo, $user, $groupId) : Groups::leave($pdo, $user, $groupId);
Http::ok(['group' => $group]);
