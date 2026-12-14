# Study Group Finder: Assignment 2 (PHP + PDO + Fetch)

**CS 344 Web Engineering, Assignment 2**
**Assigned idea:** 06, Study Group Finder
**Instructor rule / data variant:** _<add the rule your instructor gave you here, and note where in the app it appears>_
**Stage 1 (client-side prototype):** [`../`](../) and https://hk8028844.github.io/group-study-finder/

This stage extends the Assignment 1 prototype with a real back end. The user problem, the six sample groups and the visual design are unchanged. What is new: groups are stored in a SQLite database, PHP serves them as JSON, and the browser talks to it with `fetch()` and `async/await`. People now have accounts, so a group belongs to the person who created it.

![Desktop view, logged in](screenshots/logged-in-desktop.png)

## What it does

| Workflow | How |
| --- | --- |
| **Read** | Browse, search and filter groups. Filtering happens on the server (`GET api/groups.php?q=&course=&day=&mode=`). |
| **Create** | Logged-in users create a group; they become its first member. |
| **Update** | The organiser edits a group (title, time, capacity, ...). Capacity can't drop below the current member count, and the new time can't clash with a member's other group. |
| **Delete** | The organiser deletes a group after a confirmation dialog. |
| **Join / leave** | Server-enforced: no joining a full group, a clashing group, or the same group twice. |
| **Accounts** | Register, log in, log out. Passwords are hashed. |
| **Details page** | `group.php?id=N` is a server-rendered page for one group. |

UI states: **loading** (spinner), **success** (confirmation messages), **empty** (no groups / no matches, with next actions), **error** (clear message plus a *Try again* button). Nothing reloads the page.

## Run it locally

Requirements: **PHP 8.1 or newer** with the `pdo_sqlite` extension (a normal PHP install has it). No Composer, no npm, no web server setup. It was developed and tested on PHP 8.3; the code uses no feature that PHP 8.5 removed.

```bash
cd assignment-2
php database/seed.php          # creates data/study_groups.sqlite and loads the 6 sample groups
php -S localhost:8000 -t public
```

Open <http://localhost:8000>.

`seed.php` prints a **demo login** (username `demo`, with a random password shown once). You can also just click **Log in or register** and create your own account. Use `php database/seed.php --reset` to start again, and set `SGF_DEMO_PASSWORD=...` before running it if you want a fixed demo password. No password is stored in the repository.

> `-t public` matters: only `public/` is served, so the database file and the PHP source are never reachable from the browser.

**Try this in class:** log in, join *Cloud project planning* (Tuesday 17:00), then notice *Exam revision circle* (Tuesday 17:30) is disabled with a clash message. Create a group with the title `     x     ` (the browser accepts it, the server rejects it). Edit and delete your own group. Open someone else's group and see there is no Edit button; the tests prove the server refuses it too.

## Project layout

```
assignment-2/
├── public/                 the only folder a web server exposes
│   ├── index.html          page (Assignment 1 design)
│   ├── style.css           Assignment 1 styles + a small additions section
│   ├── script.js           Fetch + async/await UI
│   ├── group.php           server-rendered detail page (HTML-encoded output)
│   └── api/
│       ├── groups.php      JSON: list, read, create, update, delete
│       ├── membership.php  JSON: join, leave
│       └── auth.php        JSON: session, register, log in, log out
├── src/                    PHP classes (Db, Groups, Auth, Validator, Http, ApiException)
├── database/
│   ├── schema.sql          tables, constraints, indexes
│   └── seed.php            creates the database and loads the sample data
├── tests/
│   ├── run.php             23 automated back-end tests
│   └── ui_check.py         optional browser test (Playwright) that also made the screenshots
├── data/                   SQLite file lives here (git-ignored)
└── design-note.md          design decisions, data model, API, security, test plan
```

## Database

Four tables (full diagram in [`design-note.md`](design-note.md)): `users`, `study_groups`, `memberships` (who joined what, so seats left is `capacity - COUNT(members)` and is never stored twice) and `login_attempts`. `CHECK` constraints repeat the validation rules, and foreign keys cascade on delete.

## JSON API

All replies look like `{"ok": true, "data": ...}` or `{"ok": false, "error": {"code", "message", "fields"?}}` with a fitting status code (200, 201, 400, 401, 403, 404, 405, 409, 415, 422, 429, 503, 500).

| Method and URL | Purpose | Needs login + CSRF |
| --- | --- | --- |
| `GET api/groups.php?q=&course=&day=&mode=` | list with summary and course list | no |
| `GET api/groups.php?id=3` | one group | no |
| `POST api/groups.php` | create | yes |
| `PUT api/groups.php?id=3` | update (organiser only) | yes |
| `DELETE api/groups.php?id=3` | delete (organiser only) | yes |
| `POST api/membership.php?group_id=3` | join | yes |
| `DELETE api/membership.php?group_id=3` | leave | yes |
| `GET api/auth.php` | current user and CSRF token | no |
| `POST api/auth.php` `{action: register/login/logout}` | account actions | CSRF only |

## Security measures

| Risk | What the code does | Where |
| --- | --- | --- |
| SQL injection | PDO prepared statements with bound values for every query that includes user input; real (not emulated) prepares; `LIKE` wildcards escaped | `src/Groups.php`, `src/Auth.php` |
| Bad input | Server validates every field (types, lengths, ranges, allowed lists, control characters, midnight overflow); browser validation is only a convenience | `src/Validator.php` |
| XSS | `group.php` passes every user value through `htmlspecialchars` (`e()`); `script.js` only uses `textContent`; JSON is hex-encoded (`<` becomes `\u003C`); CSP header and meta tag block inline scripts | `public/group.php`, `script.js`, `src/Http.php` |
| CSRF | Per-session random token returned by `api/auth.php` and required in an `X-CSRF-Token` header on every change; token rotates on log-in/out; `Origin` header checked; `SameSite=Lax` cookie; JSON-only bodies | `src/Http.php`, `src/Auth.php` |
| Broken access control | Create/join/leave need a session; edit/delete check `owner_id` on the server (401 vs 403 vs 404) | `src/Groups.php` |
| Session attacks | `HttpOnly`, `SameSite`, strict mode; session id regenerated on log-in/out; user re-read from the database each request | `src/Auth.php` |
| Passwords | `password_hash` / `password_verify`; same timing for unknown users; 5 failed attempts per 10 minutes then HTTP 429 | `src/Auth.php` |
| Race conditions | Join, update and delete run in `BEGIN IMMEDIATE` transactions so two people cannot take the last seat | `src/Db.php` |
| Information leaks | Unexpected errors are logged and returned as a generic 500; `display_errors` is off | `src/Http.php` |
| Browser storage | `localStorage` holds only the optional "remember my filters" choice (course, day, mode). No user data, no token. | `script.js` |

## Tests

```bash
php tests/run.php
```

It builds a temporary database, starts PHP's built-in server on a free port, and sends real HTTP requests with cookies and CSRF tokens, the way a browser does. Your real data is never touched. **23 tests, all passing**, including:

- **Invalid / missing input:** empty form, boundary values (title length, capacity 1/13/2.5, 25:00, session past midnight), bad JSON, wrong content type, bad registration.
- **Successful update:** create, read, update and delete as the organiser; capacity rule; moving a group to a free slot.
- **Unauthorized / invalid operations:** 401 without log-in, 403 editing or deleting someone else's group, 403 without CSRF token or from another origin, stale token after log-in, locked out after repeated wrong passwords, joining a full or clashing group, joining twice.
- **Security:** SQL-injection text in search, `<script>` in a title is encoded in HTML and JSON, password stored hashed.

While writing these, the tests caught a real bug (schedule clashes were not detected on the server, because PDO sends bound values as text and SQLite orders numbers before text). It is fixed with `CAST(... AS INTEGER)` and explained in a comment in `src/Groups.php`.

The optional `tests/ui_check.py` drives a real Chromium browser through the whole UI (loading, empty, error and retry states, login, join, clash, create with a server-side error, edit, delete, remembered filters, responsive layout, no console errors). Run it with `pip install playwright` and `python3 tests/ui_check.py http://localhost:8000 <demo-password>`.

## Screenshots

| Mobile (360 px) | Tablet (768 px) |
| --- | --- |
| ![Mobile](screenshots/mobile.png) | ![Tablet](screenshots/tablet.png) |

| Loading | Empty | Error with retry |
| --- | --- | --- |
| ![Loading](screenshots/state-loading.png) | ![Empty](screenshots/state-empty.png) | ![Error](screenshots/state-error.png) |

| Log in | Server-side validation | Confirm delete |
| --- | --- | --- |
| ![Log in](screenshots/login-dialog.png) | ![Validation](screenshots/server-validation-error.png) | ![Confirm](screenshots/confirm-delete.png) |

## Hosting note

GitHub Pages cannot run PHP, so the Assignment 1 live demo stays on Pages and this stage runs locally (commands above) or on any PHP host with a writable `data/` folder. Point the host's document root at `public/`.

## AI assistance disclosure

Claude (Anthropic's AI assistant) wrote most of the PHP back end, database schema, front-end changes, tests and documents for this stage. I gave it the assignment brief and my Assignment 1 code, and I will run the application and explain how each part works at the viewing. _<Add anything else you did yourself, and delete anything here that is not true for you.>_

No third-party libraries or assets are used: PHP's standard library, PDO/SQLite, and the browser's built-in `fetch`, `dialog` and `localStorage`. The Assignment 1 styles and layout are my own earlier work.
