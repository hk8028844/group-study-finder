<?php
declare(strict_types=1);

/**
 * Shared start-up for every PHP entry point: a tiny autoloader for the Sgf\ namespace
 * and the HTML-encoding helper used by every server-rendered page.
 */

spl_autoload_register(static function (string $class): void {
    $prefix = 'Sgf\\';
    if (strncmp($class, $prefix, strlen($prefix)) !== 0) {
        return;
    }
    $file = __DIR__ . '/' . substr($class, strlen($prefix)) . '.php';
    if (is_file($file)) {
        require $file;
    }
});

/** Encode user-controlled text before it is placed inside HTML. */
function e(?string $value): string
{
    return htmlspecialchars($value ?? '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
