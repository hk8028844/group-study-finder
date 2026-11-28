# Design note: Assignment 2

This note covers only what changed from the Assignment 1 prototype (see `../design-note.md` for the original problem, users and design choices, which still apply).

## 1. What changed and why

| Assignment 1 | Assignment 2 | Reason |
| --- | --- | --- |
| Groups in a JavaScript array; lost on refresh | Groups in SQLite, read and written by PHP through PDO | Data must outlive the page and be shared between people |
| "You" was a hard-coded member | Real accounts and sessions | Ownership ("only the organiser may edit or delete") needs an identity |
| All rules in the browser | All rules on the server; browser keeps only convenience checks | A user can bypass or edit browser code, so the server decides |
| Filtering in JS | Filtering by the server (`q`, `course`, `day`, `mode`) | Scales with the data; also demonstrates a real query API |
| Cards re-rendered from local state | Cards rendered from the server's reply after every change | One source of truth; no drift between screens |

What stayed the same: the user problem, the six sample groups, card layout, colours, typography, seat dots, clash warnings and join/leave behaviour.

## 2. Data model

```mermaid
erDiagram
    users ||--o{ study_groups : "organises (owner_id)"
    users ||--o{ memberships : "joins"
    study_groups ||--o{ memberships : "has members"
    users {
        int id PK
        text username UK "case-insensitive"
        text display_name
        text password_hash
    }
    study_groups {
        int id PK
        int owner_id FK
        text course
        text title
        text day
        text start_time "HH:MM"
        int duration_minutes
        text mode "On campus | Online"
        text location
        int capacity "2 to 12"
    }
    memberships {
        int group_id PK,FK
        int user_id PK,FK
    }
```

Decisions worth explaining:

- **Members are rows, seats are computed.** `seats_left = capacity - COUNT(memberships)`. Storing a `seats_left` column would let it disagree with the member list.
- **`start_time` + `duration_minutes`**, not an end time, as in Assignment 1; the end time and range are derived.
- **`CHECK` constraints** mirror the PHP rules so the database stays valid even if written to directly.
- **`ON DELETE CASCADE`** on memberships: deleting a group removes its members' places in one step.
- **`login_attempts`** supports the lock-out after five failed log-ins in ten minutes.

## 3. Request flow (example: joining a group)

1. Page load: `GET api/auth.php` returns who is logged in and the session's CSRF token; then `GET api/groups.php?...` returns the list. A spinner shows until it arrives.
2. The user presses **Join**. `script.js` disables the button ("Joining...") and sends `POST api/membership.php?group_id=2` with the `X-CSRF-Token` header.
3. PHP checks Origin and CSRF (403), the session (401), then opens a `BEGIN IMMEDIATE` transaction: group exists (404), not already a member (409), seats left (409), no schedule clash (409), insert the membership, commit.
4. The browser re-reads the list, redraws the cards, shows "You joined ..." and moves focus to the card's button.
5. If anything fails, the message from the server's JSON error is shown, and the list is refreshed when the cause may be stale data (404/409).

## 4. API design choices

- **One envelope**: `{ok, data}` or `{ok:false, error:{code, message, fields?}}`. The browser has a single `send()` function that either returns `data` or throws one `ApiError`, so every screen handles errors the same way.
- **Status codes mean something**: 401 not logged in, 403 not allowed or bad token, 404 missing, 409 conflicts with current state (full, clash, duplicate, already a member), 422 invalid input (with a message per field), 429 too many log-ins, 503 database not created.
- **Authorisation order**: login (401), existence (404), ownership (403), then validation (422); an outsider never learns whether their data would have been valid.
- **`PUT` replaces the whole group**, so the edit form sends every field and the validator is the same for create and update.
- **Fetch details**: `AbortController` cancels an outdated search request when the user keeps typing; searching is debounced by 250 ms; an expired CSRF token is refreshed and the request retried once.

## 5. Security design

See the table in `README.md` for the full list. The principle: **never trust the browser**. Everything arriving from it (JSON body, query string, headers, cookies) is validated or checked before use, and everything leaving for HTML is encoded. CSRF is defended in depth: a secret header token, an Origin check, a `SameSite=Lax` cookie and JSON-only bodies.

Known limits, stated honestly: the log-in lock-out is per username (an attacker could lock a known username out for ten minutes; a per-IP limit would need more infrastructure); there is no email verification or password reset; SQLite allows one writer at a time, which is fine for a course project but is the first thing to replace under heavy load.

## 6. Test plan

| # | Category | Case | Expected |
| --- | --- | --- | --- |
| 1 | Invalid/missing input | Create with blank, whitespace-only, out-of-range and wrong-type fields | 422 with a message for every field |
| 2 | Invalid/missing input | Boundaries: title 4/61 chars, capacity 1/13/2.5, time 25:00, 23:30 + 1 h, course `<b>` | each rejected on the right field |
| 3 | Invalid/missing input | Bad JSON, text/plain, empty body, JSON array, PATCH | 400 / 415 / 400 / 400 / 405 |
| 4 | Successful update | Organiser creates, reads, edits, deletes | 201, 200 with new values, 200, then 404 |
| 5 | Successful update | Move a group to a free slot | 200 |
| 6 | Unauthorized | Create / join / delete when logged out | 401 |
| 7 | Unauthorized | Edit or delete another user's group | 403, data unchanged |
| 8 | Unauthorized | Missing, wrong or stale CSRF token; foreign Origin | 403 |
| 9 | Unauthorized | Six wrong passwords in a row | 401 x5, then 429 |
| 10 | Invalid operation | Join a full group, a clashing group, the same group twice; leave twice | 409 each |
| 11 | Invalid operation | Move a group onto a slot clashing with a member's other group | 409, other group's title not revealed |
| 12 | Security | SQL-injection text and a literal `%` in search | no results, tables intact |
| 13 | Security | `<script>` title and `"><img onerror>` location | encoded in `group.php` and in JSON |
| 14 | Security | Password in the database | hashed, verifies |
| 15 | Error handling | Database file missing or empty | clear 503 JSON, no path or trace |

Automated: `php tests/run.php` (23 tests covering the table above). Browser: `tests/ui_check.py` checks the loading, empty, error and retry states, log-in, join/clash, create with a server-side error, edit, delete, remembered filters and the layouts at 360, 768 and 1280 px, and fails on any console error.

## 7. Accessibility carried over and added

Labels on every field, visible focus, 44 px targets and live-region messages from Assignment 1 remain. New: native `<dialog>` elements (focus trapped, Escape closes) for log-in and delete confirmation; buttons announce a busy state; field errors set `aria-invalid` and move focus to the first bad field; action buttons keep unique accessible names ("Edit: <title>"); the spinner respects `prefers-reduced-motion`.

## 8. Ideas for Assignment 3

The same API shape maps to Express routes. `users` becomes a `users` collection with a role field; `study_groups` a `groups` collection; `memberships` can be an array of user ids on the group document (small, bounded by capacity) with a unique check. Validation rules in `Validator.php` move to a schema validator on the server.
