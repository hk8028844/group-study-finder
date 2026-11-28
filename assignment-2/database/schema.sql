-- Study Group Finder, Assignment 2 schema (SQLite).
-- Foreign keys are switched on per connection in src/Db.php.
-- CHECK constraints repeat the server-side validation rules, so bad data is rejected
-- even if someone writes to the database without going through PHP.

CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE CHECK (length(username) BETWEEN 3 AND 20),
    display_name  TEXT    NOT NULL CHECK (length(display_name) BETWEEN 2 AND 30),
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS study_groups (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id         INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    course           TEXT    NOT NULL CHECK (length(course) BETWEEN 2 AND 20),
    title            TEXT    NOT NULL CHECK (length(title) BETWEEN 5 AND 60),
    day              TEXT    NOT NULL CHECK (day IN ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')),
    start_time       TEXT    NOT NULL CHECK (start_time GLOB '[0-2][0-9]:[0-5][0-9]'),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes IN (30, 60, 90, 120, 180)),
    mode             TEXT    NOT NULL CHECK (mode IN ('On campus', 'Online')),
    location         TEXT    NOT NULL CHECK (length(location) BETWEEN 1 AND 80),
    capacity         INTEGER NOT NULL CHECK (capacity BETWEEN 2 AND 12),
    created_at       TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_groups_course ON study_groups (course);
CREATE INDEX IF NOT EXISTS idx_groups_day    ON study_groups (day, start_time);

-- A member is a row here. Seats left = capacity - COUNT(rows), so it is never stored twice.
CREATE TABLE IF NOT EXISTS memberships (
    group_id  INTEGER NOT NULL REFERENCES study_groups (id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users (id)        ON DELETE CASCADE,
    joined_at TEXT    NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships (user_id);

-- Failed log-ins, used to slow down password guessing.
CREATE TABLE IF NOT EXISTS login_attempts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    username     TEXT    NOT NULL COLLATE NOCASE,
    attempted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attempts_user ON login_attempts (username, attempted_at);
