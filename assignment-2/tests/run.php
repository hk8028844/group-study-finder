<?php
declare(strict_types=1);

/**
 * Automated tests for the PHP/JSON back end.
 *
 *   php tests/run.php
 *
 * The script creates a throw-away SQLite database, seeds it, starts PHP's built-in web server
 * on a free port, and sends real HTTP requests (with cookies and CSRF tokens, like a browser).
 * Your real data/study_groups.sqlite is never touched.
 */

$root = dirname(__DIR__);
$null = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';

// ---------- A throw-away database and server ----------

$temp = sys_get_temp_dir() . '/sgf-tests-' . bin2hex(random_bytes(4));
mkdir($temp, 0775, true);
putenv('SGF_DB_PATH=' . $temp . '/test.sqlite');
putenv('SGF_DEMO_PASSWORD=Demo-Pass-1234');

exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($root . '/database/seed.php') . ' 2>&1', $seedOutput, $seedCode);
if ($seedCode !== 0) {
    fwrite(STDERR, "Could not seed the test database:\n" . implode("\n", $seedOutput) . "\n");
    exit(2);
}

$probe = stream_socket_server('tcp://127.0.0.1:0', $errno, $errstr);
$port = (int) parse_url('tcp://' . stream_socket_get_name($probe, false), PHP_URL_PORT);
fclose($probe);

$server = proc_open(
    [PHP_BINARY, '-S', "127.0.0.1:$port", '-t', $root . '/public'],
    [0 => ['file', $null, 'r'], 1 => ['file', $temp . '/server.log', 'w'], 2 => ['file', $temp . '/server.log', 'w']],
    $pipes,
);
register_shutdown_function(static function () use ($server, $temp): void {
    proc_terminate($server);
    foreach (glob($temp . '/*') ?: [] as $file) {
        @unlink($file);
    }
    @rmdir($temp);
});

$base = "http://127.0.0.1:$port";
for ($i = 0; $i < 50; $i++) {
    if (@fsockopen('127.0.0.1', $port) !== false) {
        break;
    }
    usleep(100000);
}

// ---------- A very small browser ----------

final class Browser
{
    /** @var array<string,string> */
    private array $cookies = [];
    public string $csrf = '';

    public function __construct(private string $base) {}

    /** @return array{status:int,json:?array,raw:string,headers:list<string>} */
    public function request(string $method, string $path, ?array $json = null, bool $withCsrf = true, array $extraHeaders = [], ?string $rawBody = null): array
    {
        $headers = ['Accept: application/json'];
        if ($this->cookies) {
            $headers[] = 'Cookie: ' . implode('; ', array_map(fn ($k, $v) => "$k=$v", array_keys($this->cookies), $this->cookies));
        }
        if ($withCsrf && $this->csrf !== '' && $method !== 'GET') {
            $headers[] = 'X-CSRF-Token: ' . $this->csrf;
        }
        $content = $rawBody;
        if ($json !== null) {
            $content = json_encode($json);
            $headers[] = 'Content-Type: application/json';
        }
        $context = stream_context_create(['http' => [
            'method' => $method,
            'header' => implode("\r\n", array_merge($headers, $extraHeaders)),
            'content' => $content ?? '',
            'ignore_errors' => true,
            'timeout' => 15,
        ]]);

        $raw = (string) file_get_contents($this->base . $path, false, $context);
        $responseHeaders = function_exists('http_get_last_response_headers') ? (http_get_last_response_headers() ?? []) : ($http_response_header ?? []);

        $status = 0;
        foreach ($responseHeaders as $line) {
            if (preg_match('#^HTTP/\S+ (\d{3})#', $line, $m)) {
                $status = (int) $m[1];
            } elseif (stripos($line, 'Set-Cookie:') === 0 && preg_match('/^Set-Cookie:\s*([^=]+)=([^;]*)/i', $line, $m)) {
                $this->cookies[$m[1]] = $m[2];
            }
        }
        return ['status' => $status, 'json' => json_decode($raw, true), 'raw' => $raw, 'headers' => $responseHeaders];
    }

    /** Like opening the page: get a session cookie and the CSRF token for it. */
    public function open(): void
    {
        $this->csrf = $this->request('GET', '/api/auth.php')['json']['data']['csrf_token'];
    }

    public function login(string $username, string $password): array
    {
        $response = $this->request('POST', '/api/auth.php', ['action' => 'login', 'username' => $username, 'password' => $password]);
        if ($response['status'] === 200) {
            $this->csrf = $response['json']['data']['csrf_token'];
        }
        return $response;
    }

    public function register(string $username, string $name, string $password): array
    {
        $response = $this->request('POST', '/api/auth.php', ['action' => 'register', 'username' => $username, 'display_name' => $name, 'password' => $password]);
        if ($response['status'] === 200) {
            $this->csrf = $response['json']['data']['csrf_token'];
        }
        return $response;
    }

    public function cookie(string $name): ?string
    {
        return $this->cookies[$name] ?? null;
    }
}

// ---------- Tiny test framework ----------

$results = [];
function test(string $category, string $name, callable $body): void
{
    global $results;
    try {
        $body();
        $results[] = [$category, $name, true, ''];
    } catch (Throwable $error) {
        $results[] = [$category, $name, false, $error->getMessage()];
    }
}
function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}
function same(mixed $expected, mixed $actual, string $what): void
{
    check($expected === $actual, sprintf('%s: expected %s, got %s', $what, json_encode($expected), json_encode($actual)));
}
function newBrowser(string $base): Browser
{
    $browser = new Browser($base);
    $browser->open();
    return $browser;
}
function validGroup(array $overrides = []): array
{
    return $overrides + [
        'course' => 'cs 220', 'title' => 'Data structures drill', 'day' => 'Saturday', 'time' => '10:00',
        'duration' => 60, 'mode' => 'On campus', 'location' => 'Library, table 9', 'capacity' => 4,
    ];
}
function groupByTitle(Browser $browser, string $title): ?array
{
    foreach ($browser->request('GET', '/api/groups.php')['json']['data']['groups'] as $group) {
        if ($group['title'] === $title) {
            return $group;
        }
    }
    return null;
}

// ---------- Tests ----------

// Reading

test('read', 'Guests can list the six seeded groups', function () use ($base) {
    $r = (new Browser($base))->request('GET', '/api/groups.php');
    same(200, $r['status'], 'status');
    same(6, count($r['json']['data']['groups']), 'group count');
    same(['CS 330', 'CS 344', 'MT 331', 'SE 315'], $r['json']['data']['courses'], 'courses');
    same('Web Engineering revision', $r['json']['data']['groups'][0]['title'], 'sorted by day then time (Tuesday 16:00 first)');
});

test('read', 'Search and filters narrow the list on the server', function () use ($base) {
    $browser = new Browser($base);
    same(2, count($browser->request('GET', '/api/groups.php?q=revision')['json']['data']['groups']), 'search "revision"');
    same(2, count($browser->request('GET', '/api/groups.php?course=CS%20344')['json']['data']['groups']), 'course filter');
    same(3, count($browser->request('GET', '/api/groups.php?day=Tuesday')['json']['data']['groups']), 'day filter');
    same(0, count($browser->request('GET', '/api/groups.php?q=zzzz')['json']['data']['groups']), 'no match gives an empty list');
    same(422, $browser->request('GET', '/api/groups.php?day=Someday')['status'], 'invalid filter value');
});

test('read', 'Unknown or malformed group ids are handled', function () use ($base) {
    $browser = new Browser($base);
    same(404, $browser->request('GET', '/api/groups.php?id=9999')['status'], 'unknown id');
    same(400, $browser->request('GET', '/api/groups.php?id=abc')['status'], 'malformed id');
});

// Invalid or missing input

test('invalid input', 'Creating a group with missing fields returns 422 with a message per field', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $r = $browser->request('POST', '/api/groups.php', ['title' => '     ', 'capacity' => 99, 'day' => 'Funday']);
    same(422, $r['status'], 'status');
    same('validation_failed', $r['json']['error']['code'], 'code');
    foreach (['course', 'title', 'day', 'time', 'duration', 'mode', 'location', 'capacity'] as $field) {
        check(isset($r['json']['error']['fields'][$field]), "missing message for $field");
    }
});

test('invalid input', 'Boundary values are enforced (title length, capacity, midnight)', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $post = fn (array $o) => $browser->request('POST', '/api/groups.php', validGroup($o));
    check(isset($post(['title' => 'abcd'])['json']['error']['fields']['title']), '4-character title accepted');
    check(isset($post(['title' => str_repeat('x', 61)])['json']['error']['fields']['title']), '61-character title accepted');
    check(isset($post(['capacity' => 1])['json']['error']['fields']['capacity']), 'capacity 1 accepted');
    check(isset($post(['capacity' => 13])['json']['error']['fields']['capacity']), 'capacity 13 accepted');
    check(isset($post(['capacity' => 2.5])['json']['error']['fields']['capacity']), 'capacity 2.5 accepted');
    check(isset($post(['time' => '25:00'])['json']['error']['fields']['time']), 'time 25:00 accepted');
    check(isset($post(['time' => '23:30', 'duration' => 60])['json']['error']['fields']['duration']), 'session past midnight accepted');
    check(isset($post(['course' => '<b>'])['json']['error']['fields']['course']), 'course with markup accepted');
});

test('invalid input', 'Malformed requests are rejected (bad JSON, wrong content type, empty body, array body)', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    same(400, $browser->request('POST', '/api/groups.php', null, true, ['Content-Type: application/json'], '{not json')['status'], 'bad JSON');
    same(415, $browser->request('POST', '/api/groups.php', null, true, ['Content-Type: text/plain'], 'title=x')['status'], 'wrong content type');
    same(400, $browser->request('POST', '/api/groups.php')['status'], 'empty body');
    same(400, $browser->request('POST', '/api/groups.php', null, true, ['Content-Type: application/json'], '[1,2,3]')['status'], 'JSON array body');
    same(405, $browser->request('PATCH', '/api/groups.php')['status'], 'unsupported method');
});

test('invalid input', 'Registration rules: short password, bad username, duplicate username', function () use ($base) {
    $browser = newBrowser($base);
    $r = $browser->register('ab', 'X', 'short');
    same(422, $r['status'], 'status');
    foreach (['username', 'display_name', 'password'] as $field) {
        check(isset($r['json']['error']['fields'][$field]), "missing message for $field");
    }
    same(409, $browser->register('demo', 'Someone Else', 'long-enough-1')['status'], 'username already taken (case-insensitive: "demo")');
    same(409, $browser->register('DEMO', 'Someone Else', 'long-enough-1')['status'], 'username already taken (different case)');
});

// Successful create, update, delete

test('update', 'Organiser can create, read, update and delete a group', function () use ($base) {
    $browser = newBrowser($base);
    same(200, $browser->register('tester_one', 'Tester One', 'correct-horse-1')['status'], 'register');

    $created = $browser->request('POST', '/api/groups.php', validGroup());
    same(201, $created['status'], 'create status');
    $group = $created['json']['data']['group'];
    same('CS 220', $group['course'], 'course upper-cased by the server');
    same(1, $group['member_count'], 'creator is the first member');
    check($group['is_owner'] === true && $group['is_member'] === true, 'creator should own and belong to the group');

    $updated = $browser->request('PUT', '/api/groups.php?id=' . $group['id'], validGroup(['title' => 'Data structures finals', 'capacity' => 6, 'time' => '11:30']));
    same(200, $updated['status'], 'update status');
    same('Data structures finals', $updated['json']['data']['group']['title'], 'title changed');
    same(6, $updated['json']['data']['group']['capacity'], 'capacity changed');
    same('11:30–12:30', $updated['json']['data']['group']['time_range'], 'time range recalculated');
    same('Data structures finals', $browser->request('GET', '/api/groups.php?id=' . $group['id'])['json']['data']['group']['title'], 'change persisted');

    same(200, $browser->request('DELETE', '/api/groups.php?id=' . $group['id'])['status'], 'delete status');
    same(404, $browser->request('GET', '/api/groups.php?id=' . $group['id'])['status'], 'deleted group is gone');
});

test('update', 'Capacity cannot drop below the current member count', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $group = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Capacity rule check', 'day' => 'Sunday']))['json']['data']['group'];
    $other = newBrowser($base);
    $other->register('tester_two', 'Tester Two', 'correct-horse-2');
    same(200, $other->request('POST', '/api/membership.php?group_id=' . $group['id'])['status'], 'second member joins');
    $r = $browser->request('PUT', '/api/groups.php?id=' . $group['id'], validGroup(['title' => 'Capacity rule check', 'day' => 'Sunday', 'capacity' => 2]));
    same(200, $r['status'], 'capacity 2 with 2 members is allowed');
    $r = $browser->request('PUT', '/api/groups.php?id=' . $group['id'], validGroup(['title' => 'Capacity rule check', 'day' => 'Sunday', 'capacity' => 1]));
    same(422, $r['status'], 'capacity 1 is invalid anyway');
    $browser->request('DELETE', '/api/groups.php?id=' . $group['id']);
});

// Unauthorized or invalid operations

test('unauthorized', 'Creating, joining and deleting without logging in returns 401', function () use ($base) {
    $browser = newBrowser($base);
    same(401, $browser->request('POST', '/api/groups.php', validGroup())['status'], 'create');
    same(401, $browser->request('POST', '/api/membership.php?group_id=4')['status'], 'join');
    same(401, $browser->request('DELETE', '/api/groups.php?id=4')['status'], 'delete');
});

test('unauthorized', "Users cannot edit or delete someone else's group (403) and nothing changes", function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $before = groupByTitle($browser, 'Web Engineering revision');
    same(403, $browser->request('PUT', '/api/groups.php?id=' . $before['id'], validGroup(['title' => 'Hijacked title']))['status'], 'edit');
    same(403, $browser->request('DELETE', '/api/groups.php?id=' . $before['id'])['status'], 'delete');
    same('Web Engineering revision', groupByTitle($browser, 'Web Engineering revision')['title'], 'the group is unchanged');
});

test('unauthorized', 'A request without a valid CSRF token is rejected (403) even when logged in', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $r = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'No token group']), false);
    same(403, $r['status'], 'missing token');
    same('csrf_invalid', $r['json']['error']['code'], 'code');
    $r = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Wrong token group']), false, ['X-CSRF-Token: ' . str_repeat('a', 64)]);
    same(403, $r['status'], 'wrong token');
    same(null, groupByTitle($browser, 'No token group'), 'nothing was created');
});

test('unauthorized', 'A request from another origin is blocked', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $r = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Cross site group']), true, ['Origin: https://evil.example']);
    same(403, $r['status'], 'status');
    same('origin_mismatch', $r['json']['error']['code'], 'code');
});

test('unauthorized', 'The session id changes on log-in and the old CSRF token stops working', function () use ($base) {
    $browser = newBrowser($base);
    $oldSession = $browser->cookie('sgf_session');
    $oldToken = $browser->csrf;
    $browser->login('demo', 'Demo-Pass-1234');
    check($browser->cookie('sgf_session') !== $oldSession, 'session id should be regenerated on log-in');
    check($browser->csrf !== $oldToken, 'CSRF token should be rotated on log-in');
    $browser->csrf = $oldToken;
    same(403, $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Stale token group']))['status'], 'stale token');
});

test('unauthorized', 'After logging out, protected actions return 401 again', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $r = $browser->request('POST', '/api/auth.php', ['action' => 'logout']);
    same(200, $r['status'], 'logout');
    $browser->csrf = $r['json']['data']['csrf_token'];
    same(401, $browser->request('POST', '/api/groups.php', validGroup(['title' => 'After logout']))['status'], 'create after logout');
});

test('unauthorized', 'Repeated wrong passwords lock the account for a while (429)', function () use ($base) {
    $browser = newBrowser($base);
    for ($i = 1; $i <= 5; $i++) {
        same(401, $browser->login('hassan', 'wrong-password-' . $i)['status'], "attempt $i");
    }
    same(429, $browser->login('hassan', 'wrong-password-6')['status'], 'sixth attempt is blocked');
});

// Join, leave and business rules

test('rules', 'Joining: full group (409), schedule clash (409), success, duplicate join (409), leave, leave again (409)', function () use ($base) {
    $browser = newBrowser($base);
    $browser->register('tester_three', 'Tester Three', 'correct-horse-3');
    $groups = fn () => array_column($browser->request('GET', '/api/groups.php')['json']['data']['groups'], null, 'title');

    $all = $groups();
    same('full', $all['OS midterm prep']['join_state'], 'full group state');
    $full = $browser->request('POST', '/api/membership.php?group_id=' . $all['OS midterm prep']['id']);
    same(409, $full['status'], 'join full group');
    same('group_full', $full['json']['error']['code'], 'full code');

    same(200, $browser->request('POST', '/api/membership.php?group_id=' . $all['Cloud project planning']['id'])['status'], 'join Tuesday 17:00');
    $clash = $browser->request('POST', '/api/membership.php?group_id=' . $all['Exam revision circle']['id']);
    same(409, $clash['status'], 'join overlapping Tuesday 17:30');
    same('schedule_clash', $clash['json']['error']['code'], 'clash code');
    same('clash', $groups()['Exam revision circle']['join_state'], 'clash state shown to the client');

    same(409, $browser->request('POST', '/api/membership.php?group_id=' . $all['Cloud project planning']['id'])['status'], 'join twice');
    $left = $browser->request('DELETE', '/api/membership.php?group_id=' . $all['Cloud project planning']['id']);
    same(200, $left['status'], 'leave');
    same(3, $left['json']['data']['group']['member_count'], 'back to the three original members');
    same(409, $browser->request('DELETE', '/api/membership.php?group_id=' . $all['Cloud project planning']['id'])['status'], 'leave again');
    same(404, $browser->request('POST', '/api/membership.php?group_id=9999')['status'], 'join missing group');
});

test('rules', 'Creating a group that overlaps one you already joined, or duplicates one, returns 409', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $first = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Overlap base group', 'day' => 'Monday', 'time' => '09:00']));
    same(201, $first['status'], 'first group');
    $overlap = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Overlap second group', 'day' => 'Monday', 'time' => '09:30', 'location' => 'Elsewhere']));
    same(409, $overlap['status'], 'overlapping slot');
    check(isset($overlap['json']['error']['fields']['time']), 'clash should point at the time field');
    $duplicate = $browser->request('POST', '/api/groups.php', validGroup(['title' => 'Duplicate of first', 'day' => 'Monday', 'time' => '09:00', 'location' => 'LIBRARY, TABLE 9']));
    same(409, $duplicate['status'], 'duplicate course/day/time/location (case-insensitive)');
    $browser->request('DELETE', '/api/groups.php?id=' . $first['json']['data']['group']['id']);
});

test('rules', "Moving a group onto a time that clashes with a member's other group is refused (409)", function () use ($base) {
    $organiser = newBrowser($base);
    $organiser->register('tester_four', 'Tester Four', 'correct-horse-4');
    $member = newBrowser($base);
    $member->register('tester_five', 'Tester Five', 'correct-horse-5');

    $other = $member->request('POST', '/api/groups.php', validGroup(['title' => 'Member own group', 'day' => 'Monday', 'time' => '15:00', 'location' => 'Room A']))['json']['data']['group'];
    $moving = $organiser->request('POST', '/api/groups.php', validGroup(['title' => 'Group that will move', 'day' => 'Monday', 'time' => '13:00', 'location' => 'Room B']))['json']['data']['group'];
    same(200, $member->request('POST', '/api/membership.php?group_id=' . $moving['id'])['status'], 'member joins the group that will move');

    $clash = $organiser->request('PUT', '/api/groups.php?id=' . $moving['id'], validGroup(['title' => 'Group that will move', 'day' => 'Monday', 'time' => '15:30', 'location' => 'Room B']));
    same(409, $clash['status'], 'move onto the member\'s other group');
    same('schedule_clash', $clash['json']['error']['code'], 'code');
    check(!str_contains($clash['raw'], 'Member own group'), "the other member's group title must not be revealed");

    $fine = $organiser->request('PUT', '/api/groups.php?id=' . $moving['id'], validGroup(['title' => 'Group that will move', 'day' => 'Monday', 'time' => '16:30', 'location' => 'Room B']));
    same(200, $fine['status'], 'move to a free slot');

    $organiser->request('DELETE', '/api/groups.php?id=' . $moving['id']);
    $member->request('DELETE', '/api/groups.php?id=' . $other['id']);
});

// Injection and output encoding

test('security', 'SQL injection in the search box is treated as plain text', function () use ($base) {
    $browser = new Browser($base);
    $r = $browser->request('GET', '/api/groups.php?q=' . rawurlencode("' OR 1=1; DROP TABLE study_groups; --"));
    same(200, $r['status'], 'status');
    same(0, count($r['json']['data']['groups']), 'no results');
    check(count($browser->request('GET', '/api/groups.php')['json']['data']['groups']) >= 6, 'the study_groups table should still hold the seeded groups');
    $wild = $browser->request('GET', '/api/groups.php?q=' . rawurlencode('%'));
    same(0, count($wild['json']['data']['groups']), 'a literal % is not a wildcard');
});

test('security', 'A script tag in a title is encoded in HTML output and in JSON', function () use ($base) {
    $browser = newBrowser($base);
    $browser->login('demo', 'Demo-Pass-1234');
    $payload = '<script>alert(1)</script>';
    $r = $browser->request('POST', '/api/groups.php', validGroup(['title' => $payload, 'day' => 'Sunday', 'time' => '08:00', 'location' => '"><img src=x onerror=alert(2)>']));
    same(201, $r['status'], 'stored as plain text');
    $id = $r['json']['data']['group']['id'];

    $page = $browser->request('GET', '/group.php?id=' . $id)['raw'];
    check(!str_contains($page, '<script>alert(1)'), 'raw <script> found in group.php');
    check(!str_contains($page, '<img src=x'), 'raw <img> found in group.php');
    check(str_contains($page, '&lt;script&gt;alert(1)&lt;/script&gt;'), 'title is not HTML-encoded in group.php');
    check(str_contains($page, '&quot;&gt;&lt;img src=x onerror=alert(2)&gt;'), 'location is not HTML-encoded in group.php');

    $json = $browser->request('GET', '/api/groups.php?id=' . $id)['raw'];
    check(!str_contains($json, '<script>'), 'raw <script> found in the JSON response');
    check(str_contains($json, '\u003Cscript\u003E'), 'JSON should hex-encode angle brackets');
    $browser->request('DELETE', '/api/groups.php?id=' . $id);
});

test('security', 'Passwords are stored hashed, never as plain text', function () use ($temp) {
    $pdo = new PDO('sqlite:' . $temp . '/test.sqlite');
    $hash = (string) $pdo->query("SELECT password_hash FROM users WHERE username = 'demo'")->fetchColumn();
    check(str_starts_with($hash, '$'), 'hash should look like a password_hash() value');
    check(!str_contains($hash, 'Demo-Pass-1234'), 'plain-text password found in the database');
    check(password_verify('Demo-Pass-1234', $hash), 'hash should verify');
});

test('errors', 'A missing database gives a clear 503 JSON message, not a PHP error page', function () use ($base, $temp, $null) {
    // Break the schema for one request by pointing a new server at an empty file.
    $empty = $temp . '/empty.sqlite';
    touch($empty);
    $probe = stream_socket_server('tcp://127.0.0.1:0');
    $port = (int) parse_url('tcp://' . stream_socket_get_name($probe, false), PHP_URL_PORT);
    fclose($probe);
    putenv('SGF_DB_PATH=' . $empty);
    $server = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", '-t', dirname(__DIR__) . '/public'], [0 => ['file', $null, 'r'], 1 => ['file', $null, 'w'], 2 => ['file', $null, 'w']], $pipes);
    putenv('SGF_DB_PATH=' . $temp . '/test.sqlite');
    for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
        usleep(100000);
    }
    $r = (new Browser("http://127.0.0.1:$port"))->request('GET', '/api/groups.php');
    proc_terminate($server);
    same(503, $r['status'], 'status');
    same('not_initialised', $r['json']['error']['code'], 'code');
    check(!str_contains($r['raw'], dirname(__DIR__)), 'response leaks a server file path');
    check(!str_contains($r['raw'], 'Stack trace'), 'response leaks a stack trace');
});

// ---------- Report ----------

$failed = 0;
$width = max(array_map(fn ($r) => strlen($r[0]), $results));
foreach ($results as [$category, $name, $ok, $message]) {
    printf("%s  [%s] %s\n", $ok ? 'PASS' : 'FAIL', str_pad($category, $width), $name);
    if (!$ok) {
        printf("      -> %s\n", $message);
        $failed++;
    }
}
printf("\n%d tests, %d passed, %d failed\n", count($results), count($results) - $failed, $failed);
exit($failed === 0 ? 0 : 1);
