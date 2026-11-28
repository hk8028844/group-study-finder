<?php
declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

if (preg_match('#^/(data|screenshots)(/|$)#i', $path)
    || preg_match('#^/(README\.md|design-note[^/]*\.md|\..*)$#i', $path)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Not found\n";
    return true;
}

// Hide internal PHP helpers from the public API surface
if (preg_match('#^/api/(db|bootstrap|seed)\.php$#i', $path)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Not found\n";
    return true;
}

return false;