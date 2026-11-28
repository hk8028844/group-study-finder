<?php
declare(strict_types=1);

namespace Sgf;

/** Everything the JSON endpoints share: headers, error handling, request parsing, CSRF. */
final class Http
{
    private const JSON_FLAGS = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_INVALID_UTF8_SUBSTITUTE;
    private const MAX_BODY_BYTES = 65536;

    /** Call first in every API file. */
    public static function boot(): void
    {
        ini_set('display_errors', '0');
        error_reporting(E_ALL);

        set_error_handler(static function (int $level, string $message, string $file, int $line): bool {
            if (!(error_reporting() & $level)) {
                return false;
            }
            throw new \ErrorException($message, 0, $level, $file, $line);
        });
        set_exception_handler([self::class, 'handle']);

        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: no-referrer');
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    }

    /** Turns any uncaught exception into a JSON error. Internal details go to the log only. */
    public static function handle(\Throwable $error): void
    {
        if ($error instanceof ApiException) {
            $body = ['code' => $error->errorCode, 'message' => $error->getMessage()];
            if ($error->fields !== []) {
                $body['fields'] = $error->fields;
            }
            self::send($error->status, ['ok' => false, 'error' => $body]);
        }

        error_log(sprintf('[study-group-finder] %s: %s in %s:%d', $error::class, $error->getMessage(), $error->getFile(), $error->getLine()));
        self::send(500, ['ok' => false, 'error' => [
            'code' => 'server_error',
            'message' => 'Something went wrong on the server. Please try again in a moment.',
        ]]);
    }

    public static function send(int $status, array $payload): never
    {
        http_response_code($status);
        echo json_encode($payload, self::JSON_FLAGS);
        exit;
    }

    public static function ok(array $data, int $status = 200): never
    {
        self::send($status, ['ok' => true, 'data' => $data]);
    }

    /** Returns the request method, or answers 405 if it is not one of $allowed. */
    public static function method(string ...$allowed): string
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if (!in_array($method, $allowed, true)) {
            header('Allow: ' . implode(', ', $allowed));
            throw new ApiException(405, 'method_not_allowed', 'This endpoint does not accept ' . $method . ' requests.');
        }
        return $method;
    }

    /** A positive integer from the query string, or null when it is absent. */
    public static function idParam(string $name): ?int
    {
        if (!isset($_GET[$name])) {
            return null;
        }
        $id = filter_var($_GET[$name], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        if ($id === false) {
            throw new ApiException(400, 'bad_request', 'The "' . $name . '" value must be a positive whole number.');
        }
        return $id;
    }

    /** The decoded JSON object from the request body. */
    public static function body(): array
    {
        $raw = file_get_contents('php://input', false, null, 0, self::MAX_BODY_BYTES + 1);
        if ($raw === false || $raw === '') {
            throw new ApiException(400, 'bad_request', 'The request body is empty. Send a JSON object.');
        }
        if (strlen($raw) > self::MAX_BODY_BYTES) {
            throw new ApiException(413, 'payload_too_large', 'The request body is too large.');
        }
        $type = strtolower($_SERVER['CONTENT_TYPE'] ?? '');
        if (!str_starts_with($type, 'application/json')) {
            throw new ApiException(415, 'unsupported_media_type', 'Send the request with Content-Type: application/json.');
        }
        try {
            $data = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new ApiException(400, 'bad_json', 'The request body is not valid JSON.');
        }
        if (!is_array($data) || ($data !== [] && array_is_list($data))) {
            throw new ApiException(400, 'bad_json', 'The request body must be a JSON object.');
        }
        return $data;
    }

    /** Every request that changes data must carry the session's CSRF token. */
    public static function requireCsrf(): void
    {
        self::checkOrigin();

        $expected = $_SESSION['csrf'] ?? '';
        $given = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        if (!is_string($expected) || $expected === '' || !is_string($given) || !hash_equals($expected, $given)) {
            throw new ApiException(403, 'csrf_invalid', 'Your security token is missing or has expired. Reload the page and try again.');
        }
    }

    /** Browsers always send Origin on cross-site writes; reject it if it is not this site. */
    private static function checkOrigin(): void
    {
        $origin = $_SERVER['HTTP_ORIGIN'] ?? null;
        if ($origin === null) {
            return;
        }
        $parts = parse_url($origin);
        $sent = strtolower(($parts['host'] ?? '') . (isset($parts['port']) ? ':' . $parts['port'] : ''));
        $own = strtolower($_SERVER['HTTP_HOST'] ?? '');
        if ($sent === '' || !hash_equals($own, $sent)) {
            throw new ApiException(403, 'origin_mismatch', 'This request came from a different site and was blocked.');
        }
    }
}
