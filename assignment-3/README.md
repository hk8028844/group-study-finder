# Study Group Finder, Assignment 3 (React, Express, MongoDB)

**Course:** CS 344 Web Engineering, Fall 2026
**Assigned idea:** 06, Study Group Finder
**Instructor rule / data variant:** none given separately; my assigned topic is idea 06, Study Group Finder.
**Earlier stages:** Assignment 1 is in the repo root (live demo: https://hk8028844.github.io/group-study-finder/), Assignment 2 is in [`../assignment-2/`](../assignment-2/).

This is the same app again, now with a React front end, an Express API and MongoDB. The six sample groups, the rules (no full groups, no clashes, no duplicates) and the look are carried over. New in this stage: student and admin roles, a "My schedule" page with calendar export, an admin summary, and API tests.

![Desktop view](screenshots/logged-in-desktop.png)

## What you can do

- **Browse and filter** by course, day and mode, plus a text search. Guests can do this without an account.
- **Join and leave** a group. The server refuses full groups, groups that overlap one you already joined, and joining twice.
- **Create, edit and delete** groups. Editing and deleting is for the organiser or an admin.
- **Register and log in.** Passwords are hashed, and the session lives in an httpOnly cookie.
- **My schedule** (new): your groups laid out Monday to Sunday, with your weekly study time and busiest day. A button downloads them as a repeating `.ics` calendar file.
- **Admin summary** (new, admins only): accounts, groups, open seats, how full each course is, groups per day.
- **Details page** for each group with its member list.

Lists show loading, empty, error (with a Try again button) and success messages, and nothing reloads the page.

## Running it

You need Node 20 or newer and a MongoDB server (local, Docker, or a free Atlas cluster). Tested on Node 22 with MongoDB 7.

```bash
# API
cd assignment-3/server
cp .env.example .env        # Windows: copy .env.example .env
# open .env and set JWT_SECRET (the file explains how)
npm install
npm run seed                # loads the 6 sample groups and prints the demo logins once
npm run dev                 # http://localhost:4000

# React app, in a second terminal
cd assignment-3/client
npm install
npm run dev                 # http://localhost:5173
```

Open http://localhost:5173.

The seed script creates a student account (`demo`) and an admin account (`admin`) with random passwords and prints them once. If you want fixed ones, set `SGF_DEMO_PASSWORD` and `SGF_ADMIN_PASSWORD` in `.env`. `npm run seed -- --reset` wipes the data and starts over. No password or secret is in the repository, and `.env` is in `.gitignore`.

To run everything from one process, do `npm run build` in `client`, then `npm start` in `server`; Express serves the built app on http://localhost:4000. For real HTTPS hosting, set `NODE_ENV=production` and `CLIENT_ORIGIN`.

**A quick tour:** log in as `demo` and join *Cloud project planning* (Tuesday 17:00). *Exam revision circle* (Tuesday 17:30) becomes disabled with a clash message. Open **My schedule**. Then log in as `admin`: groups you don't own now have an Edit button, and **Admin summary** appears in the menu.

## Where to find what (for marking)

- **Source and run steps:** this folder and "Running it" above. Seed and demo data: `server/scripts/seed.js` (the six sample groups plus a demo and an admin account).
- **Report with diagrams and tests:** [`design-note.md`](design-note.md) (architecture, data model, join sequence, roles, test plan) and the "Tests" section here.
- **Evidence of my work:** this is an individual project; the progress is in the commit history and the tags `assignment-1`, `assignment-2`, `assignment-3`.
- **Secrets:** none in the repository. `.env` is git-ignored and only `.env.example` is committed.
- **Reused code and AI help:** listed at the end of this file.

## Folders

```
assignment-3/
  server/    Express API: models/, routes/, services/ (the rules), middleware/, lib/, scripts/seed.js, tests/
  client/    React app: components/, pages/, hooks/, context/, api.js, styles/, test/
  tests/ui_check.py   optional browser test that also took the screenshots
  design-note.md      design decisions, security, test plan
```

## PHP tables to MongoDB collections

| Assignment 2 (SQLite) | Assignment 3 (MongoDB) |
| --- | --- |
| `users` | `users`, with a new `role` field (`student` or `admin`). Username is unique ignoring letter case. |
| `study_groups` | `groups`. The organiser is an `owner` reference. `dayIndex` and `startMinutes` are stored too, so sorting and clash checks use plain numbers. |
| `memberships` | the `members` array inside each group (never more than the capacity, so at most 12). Seats left is still worked out, not stored. |
| `login_attempts` | `loginattempts`, which MongoDB cleans up by itself after ten minutes (TTL index). |
| `CHECK` constraints | Mongoose validators, plus a unique index that stops duplicate groups even if two requests arrive together. |
| `ON DELETE CASCADE` | not needed, because members live inside the group. |
| transaction for the last seat | one atomic `findOneAndUpdate` that only adds you if a seat is still free. |

## API

Every reply is `{ "ok": true, "data": ... }` or `{ "ok": false, "error": { "code", "message", "fields" } }`, the same shape as Assignment 2.

| Request | What it does | Who | Success |
| --- | --- | --- | --- |
| `GET /api/groups?q=&course=&day=&mode=` | list with summary | anyone | 200 |
| `GET /api/groups/:id` | one group | anyone | 200 |
| `POST /api/groups` | create | logged in | 201 |
| `PUT /api/groups/:id` | update | organiser or admin | 200 |
| `DELETE /api/groups/:id` | delete | organiser or admin | 200 |
| `POST /api/groups/:id/members` | join | logged in | 201 |
| `DELETE /api/groups/:id/members/me` | leave | logged in | 200 |
| `GET /api/me/schedule` and `/api/me/schedule.ics` | my week, calendar file | logged in | 200 |
| `GET /api/admin/stats` | admin summary | admin | 200 |
| `POST /api/auth/register`, `/login`, `/logout` | account | anyone | 201, 200, 200 |
| `GET /api/auth/me` | who am I, plus the CSRF token | anyone | 200 |
| `GET /api/health` | database check | anyone | 200 or 503 |

Errors: 400 bad JSON or id, 401 not logged in or wrong password, 403 not allowed (or bad CSRF token or origin), 404 not found, 409 conflict (full, clash, duplicate, already a member, name taken), 413 body too large, 415 body not JSON, 422 invalid input with a message per field, 429 too many log-in attempts, 500 anything unexpected (generic message, details only in the server log).

## Security

- Passwords: bcrypt. Five wrong passwords for a username in ten minutes locks it for the rest of that window (429).
- Secrets: `JWT_SECRET` and the database address come from environment variables. The server will not start without a long secret.
- Session: JWT in an httpOnly, SameSite=Lax cookie (Secure in production). The user is read from the database on every request, so a changed role applies straight away.
- CSRF: every change must send back a random token (`X-CSRF-Token`) that is tied to the session. There is also an Origin check, and request bodies must be JSON.
- Access control: checks run in this order: logged in (401), exists (404), owner or admin (403), valid (422). The `role` field is never read from a request, so nobody can register as an admin.
- Injection: every field is checked to be a plain string or number before it is used, so `{"$ne": null}` is rejected. Search text is escaped before it goes into a regex.
- XSS: React escapes everything it shows, the API never builds HTML, and the Content-Security-Policy only allows our own scripts and styles.
- The only thing kept in browser storage is the optional "remember my filters" choice.

## Tests

```bash
cd server && npm test      # 47 API tests
cd client && npm test      # 18 component and API-client tests
```

The API tests need MongoDB. They use the database named in `MONGODB_URI_TEST` in `.env` (it must end in `_test`, because each run empties it). They send real HTTP requests to the real app with cookies and CSRF tokens, like a browser does.

- **Normal use:** list, filters, register, log in, create, update, delete, join, leave, schedule, calendar file, admin summary.
- **Writes at the same moment:** two people creating the same group (one wins, the other gets 409), two sign-ups with the same username, and calendar text with commas, semicolons and long lines.
- **Bad input:** empty and boundary values, whitespace-only titles, wrong types, broken or oversized JSON, wrong content type, malformed ids.
- **Not allowed:** every protected route when logged out (401), editing or deleting someone else's group (403, nothing changes), a student on the admin route (403), missing or old CSRF token, a request from another origin, `role: "admin"` in the register body, lock-out after five wrong passwords, operator objects in the login form and the search.
- **Rules and races:** full group, clash, joining or leaving twice, six people going for one seat (exactly one gets it), two clashing joins at the same moment (never both).

As a sanity check, the seat check and the owner check were removed temporarily; the matching tests failed, and the code was put back.

`tests/ui_check.py` is an optional Playwright script that clicks through the app in Chromium (`python3 tests/ui_check.py http://localhost:4000 <demo-password> <admin-password>` against a freshly seeded database). It covers the loading, empty and error states, log in, join and clash, a server-side validation error, edit, delete, an expired session, focus and title after navigating, the schedule and admin pages, and the 360, 768 and 1280 px layouts. The same pages were also scanned with axe-core (0 violations at 360 and 1280 px).

## Screenshots

| Mobile | Tablet |
| --- | --- |
| ![Mobile](screenshots/mobile.png) | ![Tablet](screenshots/tablet.png) |

| My schedule | Admin summary | Details |
| --- | --- | --- |
| ![Schedule](screenshots/schedule-desktop.png) | ![Admin](screenshots/admin-desktop.png) | ![Details](screenshots/details-desktop.png) |

| Loading | Empty | Error and retry |
| --- | --- | --- |
| ![Loading](screenshots/state-loading.png) | ![Empty](screenshots/state-empty.png) | ![Error](screenshots/state-error.png) |

| Log in | Server-side validation | Confirm delete |
| --- | --- | --- |
| ![Log in](screenshots/login-dialog.png) | ![Validation](screenshots/server-validation-error.png) | ![Confirm](screenshots/confirm-delete.png) |

## Deployment

The app is one Node process plus MongoDB, so it needs a host that can run Node and a database. Two ready-made options are in the repo:

- **Render + MongoDB Atlas** (what I'd use): `render.yaml` in the repo root sets up one web service that serves both the API and the React app.
- **Vercel for the React app + Render for the API:** `client/vercel.json` forwards `/api` to the Render service, so the browser still sees one address and the cookie login keeps working.

Step by step instructions are in the hand-in notes. Not deployed yet; for the viewing it runs locally with the steps above.

## GitHub stages

Assignment 1 is in the repo root, Assignment 2 in `assignment-2/`, Assignment 3 in `assignment-3/`. The commits are tagged `assignment-1`, `assignment-2` and `assignment-3`.

## AI assistance and reused code

I used Claude, Anthropic's AI assistant, for this stage. It wrote the Express API, the MongoDB models, the React components, the tests and these docs, based on the assignment brief and my Assignment 1 and 2 code. I had it review its own work and fix the problems it found. I set up the MongoDB Atlas database and my `.env` settings on my own computer, fixed the DNS problem that stopped the app connecting, and ran the server tests (47 passing) and client tests (18 passing).

Libraries installed with npm: React, React Router, Vite, Vitest and Testing Library on the client; Express, Mongoose, bcryptjs, jsonwebtoken, cookie-parser, helmet, dotenv and supertest on the server. The layout and styles come from Assignments 1 and 2.
