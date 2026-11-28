<?php
declare(strict_types=1);

/**
 * Study groups.
 *   GET    api/groups.php?q=&course=&day=&mode=   list (filtered)
 *   GET    api/groups.php?id=3                    one group
 *   POST   api/groups.php                         create        (log in + CSRF token)
 *   PUT    api/groups.php?id=3                    update        (organiser only)
 *   DELETE api/groups.php?id=3                    delete        (organiser only)
 */

require __DIR__ . '/../../src/bootstrap.php';

use Sgf\{ApiException, Auth, Db, Groups, Http, Validator};

Http::boot();
$method = Http::method('GET', 'POST', 'PUT', 'DELETE');
$id = Http::idParam('id');

$pdo = Db::connect();
Auth::start($method !== 'GET');
$user = Auth::user($pdo);

if ($method === 'GET') {
    if ($id !== null) {
        $group = Groups::find($pdo, $id, $user) ?? throw new ApiException(404, 'not_found', 'That study group does not exist.');
        Http::ok(['group' => $group]);
    }
    Http::ok(Groups::search($pdo, $user, Validator::filters($_GET)));
}

// Everything below changes data: it needs a CSRF token and a signed-in user.
Http::requireCsrf();
$user ??= Auth::requireUser($pdo);

if ($method === 'POST') {
    if ($id !== null) {
        throw new ApiException(400, 'bad_request', 'Do not send an id when creating a group.');
    }
    Http::ok(['group' => Groups::create($pdo, $user, Http::body())], 201);
}

if ($id === null) {
    throw new ApiException(400, 'bad_request', 'The "id" of the group is required.');
}

if ($method === 'PUT') {
    Http::ok(['group' => Groups::update($pdo, $user, $id, Http::body())]);
}

Groups::delete($pdo, $user, $id);
Http::ok(['deleted_id' => $id]);
