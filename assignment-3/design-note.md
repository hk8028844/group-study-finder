# Design note, Assignment 3

Only what changed since Assignment 2. The user problem, the people it is for and the validation rules are still the ones in the earlier notes.

## What changed

| Assignment 2 | Assignment 3 | Why |
| --- | --- | --- |
| PHP and SQLite | Express and MongoDB | what the brief asks for |
| one `script.js` building the page | React components | reusable card, form, dialog and list states |
| PHP session | JWT in an httpOnly cookie | Express has no built-in sessions; the user is still read from the database on every request |
| organiser edits | organiser or admin edits | role-aware access |
| `group.php` | `/groups/:id` React page | same content, no reload |
| - | My schedule and calendar export | the new feature |
| - | admin summary | a summary view for admins only |

Unchanged: the six sample groups, the validation rules and messages, the card layout and colours, the clash and full-group behaviour, the JSON reply format, and the order of checks (401, 404, 403, 422).

## Architecture

```mermaid
flowchart LR
    B["Browser: React app"] -->|"fetch /api with cookie and X-CSRF-Token"| E["Express API"]
    E --> M["Middleware: origin check, JSON only, cookie to user, CSRF"]
    M --> R["Routes: auth, groups, me, admin"]
    R --> S["Services: seats, clashes, duplicates, roles"]
    S --> D[("MongoDB Atlas: users, groups, loginattempts")]
```

## Data model

```mermaid
erDiagram
    users ||--o{ groups : "owns"
    users }o--o{ groups : "is a member of"
    users {
        ObjectId _id
        string username "unique, any letter case"
        string displayName
        string passwordHash "never sent out"
        string role "student or admin"
    }
    groups {
        ObjectId _id
        ObjectId owner
        string course
        string title
        string day
        number dayIndex "for sorting"
        string startTime "HH:MM"
        number startMinutes "for clash checks"
        number duration
        string mode
        string location
        number capacity "2 to 12"
        ObjectId[] members "at most capacity"
    }
```

- **Members are an array inside the group.** A group holds at most 12, so the array stays tiny and one read gives a whole card. The price is that "which groups am I in?" needs an index on `members`, which I added. Deleting a group needs no clean-up.
- **Seats left is calculated** (`capacity` minus the number of members), so it can never disagree with the member list.
- **`dayIndex` and `startMinutes` are stored copies of the day and time.** In Assignment 2 a SQLite quirk (values compared as text) caused a clash bug. Here the overlap rule is a simple number query: it starts before the other ends and ends after the other starts.
- **A unique index on course, day, start time and location** (letter case ignored) is the safety net behind the friendly duplicate check.

## What happens when you press Join

1. The page asks `/api/auth/me` who you are and keeps the CSRF token in memory. The list comes from `/api/groups` through a small `useLoad` hook (spinner, error, keep the old list on screen while refreshing, cancel old requests).
2. A guest gets the log-in dialog. Otherwise the button changes to "Joining..." and `POST /api/groups/:id/members` is sent with the token.
3. The server checks origin, JSON, cookie and token, then the rules: group exists (404), not already in it (409), a seat is free (409), no clash (409).
4. The seat is taken by one `findOneAndUpdate` that only matches if you are not in the group and members are fewer than capacity, so two people can't both get the last seat. A second clash check runs right after, and if a clashing join slipped in at the same moment the join is undone.
5. The page reloads the list and the card flips to Leave.

```mermaid
sequenceDiagram
    participant U as Student
    participant R as React page
    participant A as Express API
    participant D as MongoDB
    U->>R: press Join
    R->>A: POST /api/groups/:id/members with cookie and CSRF token
    A->>A: check origin, token and login
    A->>D: find the group and my groups that overlap it
    D-->>A: group and any clashes
    A->>D: findOneAndUpdate only if not a member and a seat is free
    D-->>A: updated group, or nothing if the seat was just taken
    A->>D: second clash check
    A-->>R: 201 with the updated card, or 409 with a message
    R-->>U: "You joined" and the card shows Leave
```

## Roles

| | Guest | Student | Organiser | Admin |
| --- | --- | --- | --- | --- |
| Browse, details | yes | yes | yes | yes |
| Join, leave, create, schedule | 401 | yes | yes | yes |
| Edit or delete a group | 401 | 403 unless it is theirs | own group | any group |
| Admin summary | 401 | 403 | 403 | yes |

The role is stored on the user and never read from a request. Admin accounts come from the seed script. The server tells the page what each card allows (`canManage`, `joinState`); hiding a button is only for convenience, the API check is the protection. Admins still go through validation and the capacity and clash rules.

## My schedule

`GET /api/me/schedule` returns the joined groups by weekday plus a few numbers (groups, minutes per week, busiest day, free days, online groups). The page highlights today and links each session to its details page. The `.ics` download turns the same groups into weekly repeating events, in local "floating" time so they land at the same clock time in any time zone. Joining already blocks overlaps, so a schedule never has two sessions at once.

## React structure

Pages own the data and the actions; components are small and take props. `api.js` is the only file that calls `fetch`; it returns `data` or throws one `ApiError`, and if the CSRF token has expired it refreshes the session and retries once. Server messages show next to the right field with `aria-invalid` and `aria-describedby`, and focus jumps to the first wrong field. Log in and delete confirmation use the native `<dialog>`. After a link click the tab title changes and focus moves to the page heading, because a single-page app does not do that by itself. `style.css` from the earlier stages is copied unchanged and `app.css` only adds the new parts. There are no inline styles, which is what lets the strict Content-Security-Policy work.

## Test plan

| Area | Cases | Expected |
| --- | --- | --- |
| Normal | list, filter, create, update, delete, join, leave | 200 or 201 |
| Bad input | empty form, boundary values, whitespace title, wrong types | 422 with a message per field |
| Bad requests | broken JSON, text body, huge body, malformed id | 400, 415, 413, 400 |
| Logged out | every protected route | 401 |
| Not allowed | edit or delete someone else's group; student on admin route | 403, data unchanged |
| CSRF and origin | missing, wrong or old token; other origin | 403 |
| Security | `role: "admin"` when registering; `{"$ne": null}` in log-in and search; regex characters in search | ignored, 422, treated as plain text |
| Brute force | six wrong passwords | 401 five times, then 429 |
| Rules | full, clash, join twice, leave twice | 409 |
| Races | six people for one seat; two clashing joins together | one winner; never both |
| New feature | schedule numbers, `.ics` content, admin numbers | as expected |

## Known limits

- Logging out clears the cookie, but the token itself is not revoked and stays valid until it expires (8 hours) if someone copied it. A token blacklist or a session collection would fix that.
- The lock-out is per username, so someone could lock a known name out for ten minutes. Limiting by IP would need more setup.
- Failed log-ins for names that don't exist are stored too (so unknown and known names behave the same). They disappear after ten minutes, but someone could still fill that collection; an IP-based limit would fix it.
- The list endpoint returns every group. That is fine for a class project; with thousands of groups it would need paging.
- No email check and no password reset.
- The clash check and the seat update are two steps. The check afterwards covers the race, but a transaction (which needs a replica set) would be the stricter answer.
- Not deployed.
