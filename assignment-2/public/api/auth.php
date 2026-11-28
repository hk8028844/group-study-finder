<?php
declare(strict_types=1);

/**
 * Session and account.
 *   GET  api/auth.php                                   who am I + the CSRF token for this session
 *   POST api/auth.php {"action":"register", ...}        create an account and sign in
 *   POST api/auth.php {"action":"login", ...}           sign in
 *   POST api/auth.php {"action":"logout"}               sign out
 */

require __DIR__ . '/../../src/bootstrap.php';

use Sgf\{ApiException, Auth, Db, Http};

Http::boot();
$method = Http::method('GET', 'POST');

$pdo = Db::connect();
Auth::start();

if ($method === 'GET') {
    Http::ok(['user' => Auth::publicUser(Auth::user($pdo)), 'csrf_token' => Auth::csrfToken()]);
}

Http::requireCsrf();
$input = Http::body();

switch ($input['action'] ?? null) {
    case 'register':
        $user = Auth::register($pdo, $input);
        break;
    case 'login':
        $user = Auth::login($pdo, $input);
        break;
    case 'logout':
        Auth::logout();
        Http::ok(['user' => null, 'csrf_token' => Auth::csrfToken()]);
    default:
        throw new ApiException(400, 'bad_request', 'The "action" must be register, login or logout.');
}

Http::ok(['user' => Auth::publicUser($user), 'csrf_token' => Auth::csrfToken()]);
