<?php
declare(strict_types=1);

namespace Sgf;

use PDO;

/** Sessions, registration, log-in and the CSRF token that lives in the session. */
final class Auth
{
    private const COOKIE = 'sgf_session';
    private const MAX_FAILED_ATTEMPTS = 5;
    private const ATTEMPT_WINDOW_SECONDS = 600;
    /** Verified against when the username does not exist, so both cases take the same time. */
    private const DUMMY_HASH = '$2y$12$pKoKpK8Nkv8P/kkgkrY61e/icmDIXCqM3.DFqtqcqNb94YBFwWAMy';

    /**
     * Start (or resume) the session. Read-only endpoints pass $create = false so that a visitor
     * with no cookie does not get a session they do not need.
     */
    public static function start(bool $create = true): bool
    {
        if (session_status() === PHP_SESSION_ACTIVE) {
            return true;
        }
        if (!$create && !isset($_COOKIE[self::COOKIE])) {
            return false;
        }

        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.gc_maxlifetime', '7200');
        session_name(self::COOKIE);
        session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        session_start();

        if (empty($_SESSION['csrf']) || !is_string($_SESSION['csrf'])) {
            $_SESSION['csrf'] = bin2hex(random_bytes(32));
        }
        // Reads never modify the session, so release the file lock for other requests.
        if (in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true)) {
            session_write_close();
        }
        return true;
    }

    public static function csrfToken(): string
    {
        return is_string($_SESSION['csrf'] ?? null) ? $_SESSION['csrf'] : '';
    }

    /** @return array{id:int,username:string,display_name:string}|null */
    public static function user(PDO $pdo): ?array
    {
        $id = $_SESSION['user_id'] ?? null;
        if (!is_int($id)) {
            return null;
        }
        $statement = $pdo->prepare('SELECT id, username, display_name FROM users WHERE id = ?');
        $statement->execute([$id]);
        $row = $statement->fetch();
        if ($row === false) {
            return null;
        }
        return ['id' => (int) $row['id'], 'username' => $row['username'], 'display_name' => $row['display_name']];
    }

    /** @return array{id:int,username:string,display_name:string} */
    public static function requireUser(PDO $pdo): array
    {
        $user = self::user($pdo);
        if ($user === null) {
            throw new ApiException(401, 'login_required', 'Please log in to do that.');
        }
        return $user;
    }

    /** The only user fields the browser ever receives. */
    public static function publicUser(?array $user): ?array
    {
        return $user === null ? null : ['username' => $user['username'], 'display_name' => $user['display_name']];
    }

    /** @return array{id:int,username:string,display_name:string} */
    public static function register(PDO $pdo, array $input): array
    {
        $data = Validator::registration($input);

        $exists = $pdo->prepare('SELECT 1 FROM users WHERE username = ?');
        $exists->execute([$data['username']]);
        if ($exists->fetchColumn()) {
            throw new ApiException(409, 'username_taken', 'That username is already taken.', ['username' => 'That username is already taken.']);
        }

        $insert = $pdo->prepare('INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)');
        try {
            $insert->execute([$data['username'], $data['display_name'], password_hash($data['password'], PASSWORD_DEFAULT)]);
        } catch (\PDOException $error) {
            // Two people registering the same name at the same moment: the UNIQUE index decides.
            if (str_contains($error->getMessage(), 'UNIQUE')) {
                throw new ApiException(409, 'username_taken', 'That username is already taken.', ['username' => 'That username is already taken.']);
            }
            throw $error;
        }

        $user = ['id' => (int) $pdo->lastInsertId(), 'username' => $data['username'], 'display_name' => $data['display_name']];
        self::signIn($user['id']);
        return $user;
    }

    /** @return array{id:int,username:string,display_name:string} */
    public static function login(PDO $pdo, array $input): array
    {
        $username = is_string($input['username'] ?? null) ? trim($input['username']) : '';
        $password = is_string($input['password'] ?? null) ? $input['password'] : '';
        if ($username === '' || $password === '') {
            throw new ApiException(422, 'validation_failed', 'Enter your username and password.', [
                $username === '' ? 'username' : 'password' => 'This field is required.',
            ]);
        }

        if (self::tooManyFailures($pdo, $username)) {
            throw new ApiException(429, 'too_many_attempts', 'Too many failed log-in attempts. Please wait a few minutes and try again.');
        }

        $statement = $pdo->prepare('SELECT id, username, display_name, password_hash FROM users WHERE username = ?');
        $statement->execute([$username]);
        $row = $statement->fetch();

        $verified = password_verify($password, $row !== false ? $row['password_hash'] : self::DUMMY_HASH);
        if ($row === false || !$verified) {
            $pdo->prepare('INSERT INTO login_attempts (username, attempted_at) VALUES (?, ?)')->execute([$username, time()]);
            throw new ApiException(401, 'invalid_credentials', 'Incorrect username or password.');
        }

        $pdo->prepare('DELETE FROM login_attempts WHERE username = ?')->execute([$username]);
        self::signIn((int) $row['id']);
        return ['id' => (int) $row['id'], 'username' => $row['username'], 'display_name' => $row['display_name']];
    }

    public static function logout(): void
    {
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }

    /** A new session id on every privilege change prevents session fixation. */
    private static function signIn(int $userId): void
    {
        session_regenerate_id(true);
        $_SESSION['user_id'] = $userId;
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }

    private static function tooManyFailures(PDO $pdo, string $username): bool
    {
        $cutoff = time() - self::ATTEMPT_WINDOW_SECONDS;
        $pdo->prepare('DELETE FROM login_attempts WHERE attempted_at < ?')->execute([$cutoff - 86400]);

        $count = $pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE username = ? AND attempted_at > ?');
        $count->execute([$username, $cutoff]);
        return (int) $count->fetchColumn() >= self::MAX_FAILED_ATTEMPTS;
    }
}
