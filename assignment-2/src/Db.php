<?php
declare(strict_types=1);

namespace Sgf;

use PDO;

/** SQLite connection, schema set-up and a small transaction helper. */
final class Db
{
    public static function path(): string
    {
        $custom = getenv('SGF_DB_PATH');
        return ($custom !== false && $custom !== '') ? $custom : dirname(__DIR__) . '/data/study_groups.sqlite';
    }

    public static function connect(bool $mustExist = true): PDO
    {
        $path = self::path();

        if ($mustExist && !is_file($path)) {
            throw new ApiException(503, 'not_initialised', 'The database has not been created yet. Run "php database/seed.php" first.');
        }
        if (!$mustExist && !is_dir(dirname($path))) {
            mkdir(dirname($path), 0775, true);
        }

        $pdo = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA busy_timeout = 5000');

        if ($mustExist) {
            $hasSchema = $pdo->query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'study_groups'")->fetchColumn();
            if (!$hasSchema) {
                throw new ApiException(503, 'not_initialised', 'The database has no tables yet. Run "php database/seed.php" first.');
            }
        }
        return $pdo;
    }

    public static function initialise(PDO $pdo): void
    {
        $sql = file_get_contents(dirname(__DIR__) . '/database/schema.sql');
        if ($sql === false) {
            throw new \RuntimeException('database/schema.sql is missing.');
        }
        $pdo->exec($sql);
    }

    /**
     * Run $work inside one transaction. BEGIN IMMEDIATE takes the write lock up front, so
     * "check the seats, then insert the member" cannot be interleaved with another request.
     */
    public static function transaction(PDO $pdo, callable $work): mixed
    {
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $result = $work();
            $pdo->exec('COMMIT');
            return $result;
        } catch (\Throwable $error) {
            if ($pdo->inTransaction()) {
                $pdo->exec('ROLLBACK');
            }
            throw $error;
        }
    }
}
