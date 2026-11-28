<?php
declare(strict_types=1);

namespace Sgf;

/**
 * Server-side validation. Browser validation is only a convenience; every rule that
 * matters is checked again here before anything touches the database.
 */
final class Validator
{
    public const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    public const MODES = ['On campus', 'Online'];
    public const DURATIONS = [30, 60, 90, 120, 180];
    public const MIN_CAPACITY = 2;
    public const MAX_CAPACITY = 12;

    public static function minutes(string $time): int
    {
        [$hours, $mins] = array_map('intval', explode(':', $time));
        return $hours * 60 + $mins;
    }

    /** No mbstring needed: a string is valid UTF-8 if the "u" modifier accepts it. */
    private static function isUtf8(string $value): bool
    {
        return preg_match('//u', $value) === 1;
    }

    /** Length in characters (not bytes). Expects valid UTF-8. */
    private static function length(string $value): int
    {
        return (int) preg_match_all('/./su', $value);
    }

    /** Trim, collapse runs of whitespace, and refuse invalid UTF-8. Returns null for non-text values. */
    private static function text(mixed $value): ?string
    {
        if ($value === null) {
            return '';
        }
        if (is_int($value) || is_float($value)) {
            $value = (string) $value;
        }
        if (!is_string($value) || !self::isUtf8($value)) {
            return null;
        }
        return trim((string) preg_replace('/\s+/u', ' ', $value));
    }

    private static function hasControlCharacters(string $value): bool
    {
        return preg_match('/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u', $value) === 1;
    }

    private static function wholeNumber(mixed $value): ?int
    {
        if (is_string($value) && !preg_match('/^\d{1,4}$/', trim($value))) {
            return null;
        }
        if (!is_int($value) && !is_string($value)) {
            return null;
        }
        $number = filter_var($value, FILTER_VALIDATE_INT);
        return $number === false ? null : $number;
    }

    /**
     * @param array<string,mixed> $input
     * @return array{course:string,title:string,day:string,time:string,duration:int,mode:string,location:string,capacity:int}
     */
    public static function group(array $input): array
    {
        $errors = [];

        $course = self::text($input['course'] ?? null);
        $course = $course === null ? null : strtoupper($course);
        if ($course === null || $course === '') {
            $errors['course'] = 'Enter the course, for example CS 344.';
        } elseif (!preg_match('/^[A-Z0-9][A-Z0-9 \-]{1,19}$/', $course)) {
            $errors['course'] = 'The course must be 2 to 20 characters: letters, numbers, spaces or hyphens.';
        }

        $title = self::text($input['title'] ?? null);
        if ($title === null || self::length($title) < 5 || self::length($title) > 60) {
            $errors['title'] = 'The title must be 5 to 60 characters long. Extra spaces do not count.';
        } elseif (self::hasControlCharacters($title)) {
            $errors['title'] = 'The title contains characters that are not allowed.';
        }

        $day = $input['day'] ?? null;
        if (!is_string($day) || !in_array($day, self::DAYS, true)) {
            $errors['day'] = 'Choose a meeting day.';
        }

        $time = self::text($input['time'] ?? null);
        if ($time === null || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            $errors['time'] = 'Choose a start time, for example 16:30.';
        }

        $duration = self::wholeNumber($input['duration'] ?? null);
        if ($duration === null || !in_array($duration, self::DURATIONS, true)) {
            $errors['duration'] = 'Choose how long the session lasts.';
        } elseif (!isset($errors['time']) && self::minutes((string) $time) + $duration > 24 * 60) {
            $errors['duration'] = 'This session would run past midnight. Choose an earlier start or a shorter session.';
        }

        $mode = $input['mode'] ?? null;
        if (!is_string($mode) || !in_array($mode, self::MODES, true)) {
            $errors['mode'] = 'Choose on campus or online.';
        }

        $location = self::text($input['location'] ?? null);
        if ($location === null || $location === '') {
            $errors['location'] = 'Enter where the group will meet.';
        } elseif (self::length($location) > 80) {
            $errors['location'] = 'The location can be at most 80 characters.';
        } elseif (self::hasControlCharacters($location)) {
            $errors['location'] = 'The location contains characters that are not allowed.';
        }

        $capacity = self::wholeNumber($input['capacity'] ?? null);
        if ($capacity === null || $capacity < self::MIN_CAPACITY || $capacity > self::MAX_CAPACITY) {
            $errors['capacity'] = sprintf('Capacity must be a whole number from %d to %d.', self::MIN_CAPACITY, self::MAX_CAPACITY);
        }

        if ($errors !== []) {
            throw new ApiException(422, 'validation_failed', 'Please correct the highlighted fields.', $errors);
        }

        return [
            'course' => (string) $course,
            'title' => (string) $title,
            'day' => (string) $day,
            'time' => (string) $time,
            'duration' => (int) $duration,
            'mode' => (string) $mode,
            'location' => (string) $location,
            'capacity' => (int) $capacity,
        ];
    }

    /**
     * @param array<string,mixed> $input
     * @return array{username:string,display_name:string,password:string}
     */
    public static function registration(array $input): array
    {
        $errors = [];

        $username = self::text($input['username'] ?? null);
        if ($username === null || !preg_match('/^[A-Za-z0-9_]{3,20}$/', $username)) {
            $errors['username'] = 'Use 3 to 20 letters, numbers or underscores.';
        }

        $name = self::text($input['display_name'] ?? null);
        if ($name === null || self::length($name) < 2 || self::length($name) > 30) {
            $errors['display_name'] = 'Your name must be 2 to 30 characters long.';
        } elseif (self::hasControlCharacters($name)) {
            $errors['display_name'] = 'Your name contains characters that are not allowed.';
        }

        $password = $input['password'] ?? null;
        if (!is_string($password) || !self::isUtf8($password) || strlen($password) < 8 || strlen($password) > 72) {
            $errors['password'] = 'The password must be 8 to 72 characters long.';
        } elseif (is_string($username) && strcasecmp($password, $username) === 0) {
            $errors['password'] = 'The password cannot be the same as the username.';
        }

        if ($errors !== []) {
            throw new ApiException(422, 'validation_failed', 'Please correct the highlighted fields.', $errors);
        }

        return ['username' => (string) $username, 'display_name' => (string) $name, 'password' => (string) $password];
    }

    /**
     * Search and filter values from the query string.
     *
     * @param array<string,mixed> $query
     * @return array{q:string,course:string,day:string,mode:string}
     */
    public static function filters(array $query): array
    {
        $errors = [];

        $q = self::text($query['q'] ?? '');
        if ($q === null || self::length($q) > 60) {
            $errors['q'] = 'The search text can be at most 60 characters.';
        }

        $course = self::text($query['course'] ?? '');
        if ($course === null || self::length($course) > 20) {
            $errors['course'] = 'The course filter is not valid.';
        }

        $day = $query['day'] ?? '';
        if (!is_string($day) || ($day !== '' && !in_array($day, self::DAYS, true))) {
            $errors['day'] = 'The day filter is not valid.';
        }

        $mode = $query['mode'] ?? '';
        if (!is_string($mode) || ($mode !== '' && !in_array($mode, self::MODES, true))) {
            $errors['mode'] = 'The mode filter is not valid.';
        }

        if ($errors !== []) {
            throw new ApiException(422, 'validation_failed', 'One of the search filters is not valid.', $errors);
        }

        return ['q' => (string) $q, 'course' => (string) $course, 'day' => (string) $day, 'mode' => (string) $mode];
    }
}
