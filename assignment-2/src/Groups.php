<?php
declare(strict_types=1);

namespace Sgf;

use PDO;

/**
 * Study-group queries and rules. Every statement that contains user input is prepared and
 * bound; the only SQL assembled from strings is made of fixed fragments chosen in this file.
 */
final class Groups
{
    private const SELECT = 'SELECT g.id, g.owner_id, g.course, g.title, g.day, g.start_time, g.duration_minutes,
            g.mode, g.location, g.capacity, o.display_name AS owner_name,
            (SELECT COUNT(*) FROM memberships m WHERE m.group_id = g.id) AS member_count
        FROM study_groups g JOIN users o ON o.id = g.owner_id';

    private const ORDER = " ORDER BY CASE g.day WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
            WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6 ELSE 7 END, g.start_time, g.id";

    /*
     * Note for the clash queries below: PDO sends bound values to SQLite as text, and SQLite sorts
     * every number before every piece of text. Comparing minutes to a bound value without
     * CAST(... AS INTEGER) would therefore always give the wrong answer.
     */

    /** SQL for "minutes since midnight" of a group's start time (alias is always a literal from this file). */
    private static function startMinutes(string $alias): string
    {
        return "(CAST(substr($alias.start_time, 1, 2) AS INTEGER) * 60 + CAST(substr($alias.start_time, 4, 2) AS INTEGER))";
    }

    // ---------- Read ----------

    /**
     * @param array{q:string,course:string,day:string,mode:string} $filters
     * @return array{groups:list<array<string,mixed>>,summary:array<string,int>,courses:list<string>}
     */
    public static function search(PDO $pdo, ?array $user, array $filters): array
    {
        $where = [];
        $params = [];

        if ($filters['q'] !== '') {
            $like = '%' . addcslashes($filters['q'], '%_\\') . '%';
            $where[] = "(g.title LIKE :q_title ESCAPE '\\' OR g.course LIKE :q_course ESCAPE '\\')";
            $params[':q_title'] = $like;
            $params[':q_course'] = $like;
        }
        foreach (['course' => 'g.course', 'day' => 'g.day', 'mode' => 'g.mode'] as $key => $column) {
            if ($filters[$key] !== '') {
                $where[] = "$column = :$key";
                $params[":$key"] = $filters[$key];
            }
        }

        $sql = self::SELECT . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . self::ORDER;
        $statement = $pdo->prepare($sql);
        $statement->execute($params);
        $groups = self::present($pdo, $statement->fetchAll(), $user);

        $courses = $pdo->query('SELECT DISTINCT course FROM study_groups ORDER BY course')->fetchAll(PDO::FETCH_COLUMN);

        return [
            'groups' => $groups,
            'summary' => [
                'count' => count($groups),
                'open_seats' => array_sum(array_column($groups, 'seats_left')),
                'joined' => $user === null ? 0 : count(self::joinedGroups($pdo, $user['id'])),
            ],
            'courses' => array_values($courses),
        ];
    }

    /** @return array<string,mixed>|null */
    public static function find(PDO $pdo, int $id, ?array $user): ?array
    {
        $statement = $pdo->prepare(self::SELECT . ' WHERE g.id = :id');
        $statement->execute([':id' => $id]);
        $groups = self::present($pdo, $statement->fetchAll(), $user);
        return $groups[0] ?? null;
    }

    // ---------- Create, update, delete ----------

    /** @return array<string,mixed> */
    public static function create(PDO $pdo, array $user, array $input): array
    {
        $data = Validator::group($input);

        $id = Db::transaction($pdo, function () use ($pdo, $user, $data): int {
            self::assertNoDuplicate($pdo, $data, 0);

            $clash = self::userClash($pdo, $user['id'], $data['day'], $data['time'], $data['duration'], 0);
            if ($clash !== null) {
                $message = self::clashMessage($clash, 'This overlaps with your group');
                throw new ApiException(409, 'schedule_clash', $message, ['time' => $message]);
            }

            $insert = $pdo->prepare('INSERT INTO study_groups (owner_id, course, title, day, start_time, duration_minutes, mode, location, capacity)
                VALUES (:owner, :course, :title, :day, :time, :duration, :mode, :location, :capacity)');
            $insert->execute([
                ':owner' => $user['id'], ':course' => $data['course'], ':title' => $data['title'], ':day' => $data['day'],
                ':time' => $data['time'], ':duration' => $data['duration'], ':mode' => $data['mode'],
                ':location' => $data['location'], ':capacity' => $data['capacity'],
            ]);
            $groupId = (int) $pdo->lastInsertId();

            // As in Assignment 1, the person who creates a group is its first member.
            $pdo->prepare('INSERT INTO memberships (group_id, user_id) VALUES (?, ?)')->execute([$groupId, $user['id']]);
            return $groupId;
        });

        return self::mustFind($pdo, $id, $user);
    }

    /** @return array<string,mixed> */
    public static function update(PDO $pdo, array $user, int $id, array $input): array
    {
        Db::transaction($pdo, function () use ($pdo, $user, $id, $input): void {
            $group = self::ownedGroup($pdo, $user, $id);   // 404 or 403 before any validation
            $data = Validator::group($input);

            $members = self::memberCount($pdo, $id);
            if ($data['capacity'] < $members) {
                $message = "This group already has $members members, so the capacity cannot be lower than $members.";
                throw new ApiException(422, 'validation_failed', $message, ['capacity' => $message]);
            }

            self::assertNoDuplicate($pdo, $data, $id);

            if (self::memberHasClash($pdo, $id, $data['day'], $data['time'], $data['duration'])) {
                $message = 'A current member already has another group at that time, so the schedule cannot be moved there.';
                throw new ApiException(409, 'schedule_clash', $message, ['time' => $message]);
            }

            $update = $pdo->prepare("UPDATE study_groups SET course = :course, title = :title, day = :day, start_time = :time,
                    duration_minutes = :duration, mode = :mode, location = :location, capacity = :capacity,
                    updated_at = datetime('now')
                WHERE id = :id");
            $update->execute([
                ':course' => $data['course'], ':title' => $data['title'], ':day' => $data['day'], ':time' => $data['time'],
                ':duration' => $data['duration'], ':mode' => $data['mode'], ':location' => $data['location'],
                ':capacity' => $data['capacity'], ':id' => $group['id'],
            ]);
        });

        return self::mustFind($pdo, $id, $user);
    }

    public static function delete(PDO $pdo, array $user, int $id): void
    {
        Db::transaction($pdo, function () use ($pdo, $user, $id): void {
            self::ownedGroup($pdo, $user, $id);
            $pdo->prepare('DELETE FROM study_groups WHERE id = ?')->execute([$id]);   // memberships cascade
        });
    }

    // ---------- Joining and leaving ----------

    /** @return array<string,mixed> */
    public static function join(PDO $pdo, array $user, int $id): array
    {
        Db::transaction($pdo, function () use ($pdo, $user, $id): void {
            $group = self::row($pdo, $id) ?? throw new ApiException(404, 'not_found', 'That study group no longer exists.');

            if (self::isMember($pdo, $id, $user['id'])) {
                throw new ApiException(409, 'already_member', 'You are already in this group.');
            }
            if (self::memberCount($pdo, $id) >= (int) $group['capacity']) {
                throw new ApiException(409, 'group_full', 'This group is full.');
            }
            $clash = self::userClash($pdo, $user['id'], $group['day'], $group['start_time'], (int) $group['duration_minutes'], $id);
            if ($clash !== null) {
                throw new ApiException(409, 'schedule_clash', self::clashMessage($clash, 'Overlaps with your group'));
            }

            $pdo->prepare('INSERT INTO memberships (group_id, user_id) VALUES (?, ?)')->execute([$id, $user['id']]);
        });

        return self::mustFind($pdo, $id, $user);
    }

    /** @return array<string,mixed> */
    public static function leave(PDO $pdo, array $user, int $id): array
    {
        if (self::row($pdo, $id) === null) {
            throw new ApiException(404, 'not_found', 'That study group no longer exists.');
        }
        $statement = $pdo->prepare('DELETE FROM memberships WHERE group_id = ? AND user_id = ?');
        $statement->execute([$id, $user['id']]);
        if ($statement->rowCount() === 0) {
            throw new ApiException(409, 'not_member', 'You are not in this group.');
        }
        return self::mustFind($pdo, $id, $user);
    }

    // ---------- Rules ----------

    /** @return array<string,mixed> */
    private static function ownedGroup(PDO $pdo, array $user, int $id): array
    {
        $group = self::row($pdo, $id) ?? throw new ApiException(404, 'not_found', 'That study group no longer exists.');
        if ((int) $group['owner_id'] !== $user['id']) {
            throw new ApiException(403, 'forbidden', 'Only the person who created this group can change or delete it.');
        }
        return $group;
    }

    private static function assertNoDuplicate(PDO $pdo, array $data, int $ignoreId): void
    {
        $statement = $pdo->prepare('SELECT 1 FROM study_groups
            WHERE course = :course AND day = :day AND start_time = :time AND location = :location COLLATE NOCASE AND id <> :id');
        $statement->execute([':course' => $data['course'], ':day' => $data['day'], ':time' => $data['time'], ':location' => $data['location'], ':id' => $ignoreId]);
        if ($statement->fetchColumn()) {
            $message = 'A group with the same course, day, start time and location already exists.';
            throw new ApiException(409, 'duplicate_group', $message, ['location' => $message]);
        }
    }

    /** A group this user has joined that overlaps the given slot (other than $ignoreId), if any. */
    private static function userClash(PDO $pdo, int $userId, string $day, string $time, int $duration, int $ignoreId): ?array
    {
        $start = Validator::minutes($time);
        $statement = $pdo->prepare('SELECT g.title, g.day, g.start_time, g.duration_minutes
            FROM memberships m JOIN study_groups g ON g.id = m.group_id
            WHERE m.user_id = :user AND g.id <> :ignore AND g.day = :day
              AND ' . self::startMinutes('g') . ' < CAST(:end AS INTEGER)
              AND CAST(:start AS INTEGER) < ' . self::startMinutes('g') . ' + g.duration_minutes
            LIMIT 1');
        $statement->execute([':user' => $userId, ':ignore' => $ignoreId, ':day' => $day, ':end' => $start + $duration, ':start' => $start]);
        $row = $statement->fetch();
        return $row === false ? null : $row;
    }

    /** True if any current member of the group already has another group overlapping the given slot. */
    private static function memberHasClash(PDO $pdo, int $groupId, string $day, string $time, int $duration): bool
    {
        $start = Validator::minutes($time);
        $statement = $pdo->prepare('SELECT 1
            FROM memberships mine
            JOIN memberships other ON other.user_id = mine.user_id AND other.group_id <> mine.group_id
            JOIN study_groups g ON g.id = other.group_id
            WHERE mine.group_id = :group AND g.day = :day
              AND ' . self::startMinutes('g') . ' < CAST(:end AS INTEGER)
              AND CAST(:start AS INTEGER) < ' . self::startMinutes('g') . ' + g.duration_minutes
            LIMIT 1');
        $statement->execute([':group' => $groupId, ':day' => $day, ':end' => $start + $duration, ':start' => $start]);
        return $statement->fetchColumn() !== false;
    }

    private static function clashMessage(array $clash, string $prefix): string
    {
        return sprintf('%s "%s" (%s, %s).', $prefix, $clash['title'], $clash['day'], self::range($clash['start_time'], (int) $clash['duration_minutes']));
    }

    // ---------- Helpers ----------

    /** @return array<string,mixed>|null */
    private static function row(PDO $pdo, int $id): ?array
    {
        $statement = $pdo->prepare('SELECT id, owner_id, course, title, day, start_time, duration_minutes, mode, location, capacity
            FROM study_groups WHERE id = ?');
        $statement->execute([$id]);
        $row = $statement->fetch();
        return $row === false ? null : $row;
    }

    private static function memberCount(PDO $pdo, int $groupId): int
    {
        $statement = $pdo->prepare('SELECT COUNT(*) FROM memberships WHERE group_id = ?');
        $statement->execute([$groupId]);
        return (int) $statement->fetchColumn();
    }

    private static function isMember(PDO $pdo, int $groupId, int $userId): bool
    {
        $statement = $pdo->prepare('SELECT 1 FROM memberships WHERE group_id = ? AND user_id = ?');
        $statement->execute([$groupId, $userId]);
        return $statement->fetchColumn() !== false;
    }

    /** @return list<array<string,mixed>> */
    private static function joinedGroups(PDO $pdo, int $userId): array
    {
        $statement = $pdo->prepare('SELECT g.id, g.title, g.day, g.start_time, g.duration_minutes
            FROM memberships m JOIN study_groups g ON g.id = m.group_id WHERE m.user_id = ?');
        $statement->execute([$userId]);
        return $statement->fetchAll();
    }

    /** @return array<string,mixed> */
    private static function mustFind(PDO $pdo, int $id, ?array $user): array
    {
        return self::find($pdo, $id, $user) ?? throw new ApiException(404, 'not_found', 'That study group no longer exists.');
    }

    private static function range(string $start, int $duration): string
    {
        $end = Validator::minutes($start) + $duration;
        return sprintf("%s\u{2013}%02d:%02d", $start, intdiv($end, 60), $end % 60);
    }

    private static function overlaps(array $a, array $b): bool
    {
        $aStart = Validator::minutes($a['start_time']);
        $bStart = Validator::minutes($b['start_time']);
        return $a['day'] === $b['day']
            && $aStart < $bStart + (int) $b['duration_minutes']
            && $bStart < $aStart + (int) $a['duration_minutes'];
    }

    /**
     * Turn database rows into the objects the browser receives, including what this particular
     * visitor can do with each group (join, leave, blocked by a clash, or edit).
     *
     * @param list<array<string,mixed>> $rows
     * @return list<array<string,mixed>>
     */
    private static function present(PDO $pdo, array $rows, ?array $user): array
    {
        if ($rows === []) {
            return [];
        }

        $ids = array_map(static fn (array $row): int => (int) $row['id'], $rows);
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $statement = $pdo->prepare("SELECT m.group_id, m.user_id, u.display_name
            FROM memberships m JOIN users u ON u.id = m.user_id
            WHERE m.group_id IN ($placeholders) ORDER BY m.joined_at, u.id");
        $statement->execute($ids);

        $names = [];
        $memberIds = [];
        foreach ($statement->fetchAll() as $member) {
            $names[(int) $member['group_id']][] = $member['display_name'];
            $memberIds[(int) $member['group_id']][] = (int) $member['user_id'];
        }

        $mine = $user === null ? [] : self::joinedGroups($pdo, $user['id']);
        $result = [];

        foreach ($rows as $row) {
            $id = (int) $row['id'];
            $count = (int) $row['member_count'];
            $capacity = (int) $row['capacity'];
            $isMember = $user !== null && in_array($user['id'], $memberIds[$id] ?? [], true);

            $state = 'open';
            $note = '';
            if ($isMember) {
                [$state, $note] = ['joined', 'You are in this group.'];
            } elseif ($count >= $capacity) {
                [$state, $note] = ['full', 'This group is full.'];
            } else {
                foreach ($mine as $joined) {
                    if ((int) $joined['id'] !== $id && self::overlaps($row, $joined)) {
                        [$state, $note] = ['clash', self::clashMessage($joined, 'Overlaps with your group')];
                        break;
                    }
                }
            }

            $result[] = [
                'id' => $id,
                'course' => $row['course'],
                'title' => $row['title'],
                'day' => $row['day'],
                'time' => $row['start_time'],
                'duration' => (int) $row['duration_minutes'],
                'time_range' => self::range($row['start_time'], (int) $row['duration_minutes']),
                'mode' => $row['mode'],
                'location' => $row['location'],
                'capacity' => $capacity,
                'member_count' => $count,
                'seats_left' => max(0, $capacity - $count),
                'members' => $names[$id] ?? [],
                'organiser' => $row['owner_name'],
                'is_owner' => $user !== null && (int) $row['owner_id'] === $user['id'],
                'is_member' => $isMember,
                'join_state' => $state,
                'join_note' => $note,
            ];
        }
        return $result;
    }
}
