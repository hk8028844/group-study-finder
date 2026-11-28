<?php
declare(strict_types=1);

namespace Sgf;

/**
 * An error the browser is allowed to see: an HTTP status, a machine-readable code
 * and a safe message. Anything else that goes wrong is reported as a generic 500.
 */
final class ApiException extends \RuntimeException
{
    /** @param array<string,string> $fields field name => message */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $fields = [],
    ) {
        parent::__construct($message);
    }
}
