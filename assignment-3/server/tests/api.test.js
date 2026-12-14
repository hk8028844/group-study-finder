import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import mongoose from "mongoose";
import request from "supertest";
import { Group } from "../src/models/Group.js";
import { User } from "../src/models/User.js";
import {
  app, admin, connect, demo, disconnect, groupByTitle, newClient, resetDatabase, validGroup, ADMIN_PASSWORD, DEMO_PASSWORD,
} from "./helpers.js";

before(connect);
after(disconnect);
beforeEach(resetDatabase);

describe("reading groups (public)", () => {
  it("lists the six sample groups in week order with a summary", async () => {
    const res = await request(app).get("/api/groups");
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.data.groups.length, 6);
    assert.equal(res.body.data.summary.count, 6);
    assert.equal(res.body.data.summary.openSeats, 3 + 1 + 0 + 5 + 6 + 4);
    assert.deepEqual(res.body.data.courses, ["CS 330", "CS 344", "MT 331", "SE 315"]);
    const days = res.body.data.groups.map((group) => group.day);
    assert.deepEqual(days, ["Tuesday", "Tuesday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
    const tuesday = res.body.data.groups.filter((group) => group.day === "Tuesday").map((group) => group.time);
    assert.deepEqual(tuesday, ["16:00", "17:00", "17:30"]);
  });

  it("filters by search text, course, day and mode", async () => {
    const byText = await request(app).get("/api/groups").query({ q: "revision" });
    assert.equal(byText.body.data.groups.length, 2);
    const byCourse = await request(app).get("/api/groups").query({ course: "CS 344" });
    assert.equal(byCourse.body.data.groups.length, 2);
    const combined = await request(app).get("/api/groups").query({ day: "Tuesday", mode: "On campus", course: "SE 315" });
    assert.equal(combined.body.data.groups.length, 2);
    const none = await request(app).get("/api/groups").query({ q: "zzzz" });
    assert.equal(none.status, 200);
    assert.deepEqual(none.body.data.groups, []);
  });

  it("treats regex characters and operator objects in the search as plain text or bad input", async () => {
    const regex = await request(app).get("/api/groups").query({ q: ".*" });
    assert.equal(regex.status, 200);
    assert.equal(regex.body.data.groups.length, 0);   // ".*" is looked for literally, it does not match everything

    const operator = await request(app).get("/api/groups?q[$ne]=x");
    assert.equal(operator.status, 422);
    assert.ok(operator.body.error.fields.q);
    const badDay = await request(app).get("/api/groups").query({ day: "Funday" });
    assert.equal(badDay.status, 422);
  });

  it("does not expose usernames, password hashes or user ids of members", async () => {
    const res = await request(app).get("/api/groups");
    const text = JSON.stringify(res.body);
    assert.ok(!text.includes("passwordHash"));
    assert.ok(!text.includes("\"username\""));
    assert.deepEqual(res.body.data.groups[0].members, ["Ayesha", "Bilal"]);
  });

  it("returns one group, 404 for an unknown id and 400 for a malformed id", async () => {
    const list = await request(app).get("/api/groups");
    const id = list.body.data.groups[0].id;
    const one = await request(app).get(`/api/groups/${id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.data.group.id, id);

    const missing = await request(app).get(`/api/groups/${new mongoose.Types.ObjectId()}`);
    assert.equal(missing.status, 404);
    const malformed = await request(app).get("/api/groups/not-an-id");
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, "invalid_id");
  });

  it("answers unknown routes with JSON 404 and reports database health", async () => {
    const res = await request(app).get("/api/nothing-here");
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
    const health = await request(app).get("/api/health");
    assert.equal(health.status, 200);
  });
});

describe("accounts", () => {
  it("registers, sets an httpOnly cookie, hashes the password and logs in again", async () => {
    const client = newClient();
    const res = await client.register("newstudent", "New Student", "a-long-password");
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.role, "student");
    const cookie = res.headers["set-cookie"].join(";");
    assert.match(cookie, /sgf_token=/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);

    const stored = await User.findOne({ username: "newstudent" }).select("+passwordHash").lean();
    assert.notEqual(stored.passwordHash, "a-long-password");
    assert.match(stored.passwordHash, /^\$2[aby]\$/);

    const me = await client.get("/api/auth/me");
    assert.equal(me.body.data.user.username, "newstudent");
    assert.ok(me.body.data.csrfToken);

    const again = newClient();
    const login = await again.login("NewStudent", "a-long-password");   // user names are case-insensitive
    assert.equal(login.status, 200);
  });

  it("rejects a bad registration with a message per field", async () => {
    const res = await newClient().register("a!", "x", "short");
    assert.equal(res.status, 422);
    assert.ok(res.body.error.fields.username);
    assert.ok(res.body.error.fields.displayName);
    assert.ok(res.body.error.fields.password);
  });

  it("refuses a second account with the same username, whatever the letter case", async () => {
    const res = await newClient().register("DEMO", "Someone Else", "a-long-password");
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "username_taken");
  });

  it("ignores a role sent in the registration body", async () => {
    const res = await newClient().agent.post("/api/auth/register").send({
      username: "sneaky", displayName: "Sneaky One", password: "a-long-password", role: "admin",
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.role, "student");
    assert.equal((await User.findOne({ username: "sneaky" })).role, "student");
  });

  it("gives the same answer for a wrong password and an unknown user", async () => {
    const wrong = await newClient().login("demo", "not-the-password");
    const unknown = await newClient().login("nobody", "not-the-password");
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error.message, unknown.body.error.message);
  });

  it("locks a username out after five wrong passwords", async () => {
    const client = newClient();
    for (let i = 0; i < 5; i += 1) assert.equal((await client.login("demo", `wrong-${i}`)).status, 401);
    const locked = await client.login("demo", DEMO_PASSWORD);   // even the right password is refused now
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error.code, "too_many_attempts");
  });

  it("does not let NoSQL operator objects through the login form", async () => {
    const res = await newClient().agent.post("/api/auth/login").send({ username: { $ne: null }, password: { $ne: null } });
    assert.equal(res.status, 422);
    const second = await newClient().agent.post("/api/auth/login").send({ username: "demo", password: { $ne: "" } });
    assert.equal(second.status, 422);
  });

  it("logs out by clearing the cookie", async () => {
    const client = await demo();
    const res = await client.post("/api/auth/logout");
    assert.equal(res.status, 200);
    const me = await client.get("/api/auth/me");
    assert.equal(me.body.data.user, null);
  });

  it("treats a tampered or expired token as no token", async () => {
    const res = await request(app).get("/api/auth/me").set("Cookie", "sgf_token=not.a.token");
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user, null);
  });
});

describe("create, update and delete (organiser)", () => {
  it("creates a group, makes the creator its first member and sets Location", async () => {
    const client = await demo();
    const res = await client.post("/api/groups", validGroup());
    assert.equal(res.status, 201);
    assert.match(res.headers.location, /^\/api\/groups\/[0-9a-f]{24}$/);
    const group = res.body.data.group;
    assert.equal(group.isOwner, true);
    assert.equal(group.isMember, true);
    assert.equal(group.memberCount, 1);
    assert.equal(group.seatsLeft, 3);
    assert.equal(group.timeRange, "10:00\u201311:00");
  });

  it("normalises spacing and course case when saving", async () => {
    const client = await demo();
    const res = await client.post("/api/groups", validGroup({ course: " cs   344 ", title: "  Spaced    out   title " }));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.group.course, "CS 344");
    assert.equal(res.body.data.group.title, "Spaced out title");
  });

  it("rejects missing, whitespace-only and out-of-range fields with a message for each", async () => {
    const client = await demo();
    const res = await client.post("/api/groups", { title: "     x     ", capacity: 1, duration: 45, time: "25:00", mode: "Hybrid" });
    assert.equal(res.status, 422);
    for (const field of ["course", "title", "day", "time", "duration", "mode", "location", "capacity"]) {
      assert.ok(res.body.error.fields[field], `expected an error for ${field}`);
    }
  });

  it("checks the boundary values", async () => {
    const client = await demo();
    const cases = [
      [{ title: "abcd" }, "title"], [{ title: "x".repeat(61) }, "title"],
      [{ capacity: 13 }, "capacity"], [{ capacity: 2.5 }, "capacity"], [{ capacity: "abc" }, "capacity"],
      [{ time: "23:30", duration: 60 }, "duration"],
      [{ course: "<b>" }, "course"], [{ location: "x".repeat(81) }, "location"],
      [{ title: { $gt: "" } }, "title"],
    ];
    for (const [override, field] of cases) {
      const res = await client.post("/api/groups", validGroup(override));
      assert.equal(res.status, 422, JSON.stringify(override));
      assert.ok(res.body.error.fields[field], `${field} for ${JSON.stringify(override)}`);
    }
    const edges = [{ title: "abcde" }, { capacity: 2 }, { capacity: 12 }, { time: "23:00", duration: 60 }];
    for (const [index, ok] of edges.entries()) {
      // a different day each time, so the organiser's own groups never overlap
      const res = await client.post("/api/groups", validGroup({ day: ["Monday", "Wednesday", "Thursday", "Saturday"][index], ...ok }));
      assert.equal(res.status, 201, JSON.stringify(ok));
    }
  });

  it("stores script text as plain text and returns it unchanged in JSON", async () => {
    const client = await demo();
    const title = "<script>alert(1)</script>";
    const res = await client.post("/api/groups", validGroup({ title }));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.group.title, title);   // React escapes it when drawing; the API never builds HTML
  });

  it("updates your own group", async () => {
    const client = await demo();
    const created = (await client.post("/api/groups", validGroup())).body.data.group;
    const res = await client.put(`/api/groups/${created.id}`, validGroup({ title: "Renamed session", capacity: 6, time: "11:00" }));
    assert.equal(res.status, 200);
    assert.equal(res.body.data.group.title, "Renamed session");
    assert.equal(res.body.data.group.capacity, 6);
    assert.equal(res.body.data.group.timeRange, "11:00\u201312:00");
    const sorted = (await client.get("/api/groups?day=Monday")).body.data.groups;
    assert.equal(sorted[0].time, "11:00");   // the derived sort field moved with the time
  });

  it("will not lower the capacity below the number of members", async () => {
    const client = await demo();
    const created = (await client.post("/api/groups", validGroup({ capacity: 5 }))).body.data.group;
    const second = newClient();
    await second.register("second", "Second Student");
    assert.equal((await second.post(`/api/groups/${created.id}/members`)).status, 201);   // now 2 members

    assert.equal((await client.put(`/api/groups/${created.id}`, validGroup({ capacity: 2 }))).status, 200);   // 2 seats for 2 members is fine
    const third = newClient();
    await third.register("third", "Third Student");
    assert.equal((await third.post(`/api/groups/${created.id}/members`)).status, 409);                       // and now it is full

    const tooLow = await client.put(`/api/groups/${created.id}`, validGroup({ capacity: 1 }));
    assert.equal(tooLow.status, 422);
    assert.ok(tooLow.body.error.fields.capacity);
  });

  it("refuses a duplicate (same course, day, start and location, any letter case)", async () => {
    const client = await demo();
    assert.equal((await client.post("/api/groups", validGroup())).status, 201);
    const again = await client.post("/api/groups", validGroup({ title: "A different title", location: "SEECS LIBRARY, TABLE 5" }));
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "duplicate_group");
  });

  it("refuses a group that overlaps one the organiser has already joined", async () => {
    const client = await demo();
    const web = await groupByTitle(client, "Web Engineering revision");
    assert.equal((await client.post(`/api/groups/${web.id}/members`)).status, 201);   // Tuesday 16:00-17:30
    const res = await client.post("/api/groups", validGroup({ day: "Tuesday", time: "17:00", location: "Elsewhere" }));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "schedule_clash");
    const fine = await client.post("/api/groups", validGroup({ day: "Tuesday", time: "17:30", location: "Elsewhere" }));
    assert.equal(fine.status, 201);   // starts exactly when the other one ends
  });

  it("will not move a group onto a time that clashes for one of its members", async () => {
    const client = await demo();
    const mine = (await client.post("/api/groups", validGroup({ day: "Monday", time: "09:00" }))).body.data.group;
    const member = newClient();
    await member.register("member", "A Member");
    await member.post(`/api/groups/${mine.id}/members`);
    const web = await groupByTitle(member, "Web Engineering revision");
    await member.post(`/api/groups/${web.id}/members`);   // member: Monday 09:00 and Tuesday 16:00-17:30

    const move = await client.put(`/api/groups/${mine.id}`, validGroup({ day: "Tuesday", time: "17:00", location: "Moved" }));
    assert.equal(move.status, 409);
    assert.equal(move.body.error.code, "schedule_clash");
    assert.ok(!move.body.error.message.includes("Web Engineering"));   // does not reveal the other group
    const free = await client.put(`/api/groups/${mine.id}`, validGroup({ day: "Wednesday", time: "09:00", location: "Moved" }));
    assert.equal(free.status, 200);
  });

  it("deletes your own group and answers 404 afterwards", async () => {
    const client = await demo();
    const created = (await client.post("/api/groups", validGroup())).body.data.group;
    assert.equal((await client.delete(`/api/groups/${created.id}`)).status, 200);
    assert.equal((await client.get(`/api/groups/${created.id}`)).status, 404);
    assert.equal((await client.delete(`/api/groups/${created.id}`)).status, 404);
  });
});

describe("joining and leaving", () => {
  it("joins and leaves, and the seat count follows", async () => {
    const client = await demo();
    const before = await groupByTitle(client, "JavaScript practice night");
    assert.equal(before.seatsLeft, 5);
    const joined = await client.post(`/api/groups/${before.id}/members`);
    assert.equal(joined.status, 201);
    assert.equal(joined.body.data.group.seatsLeft, 4);
    assert.equal(joined.body.data.group.joinState, "joined");
    const left = await client.delete(`/api/groups/${before.id}/members/me`);
    assert.equal(left.status, 200);
    assert.equal(left.body.data.group.seatsLeft, 5);
  });

  it("refuses a full group, the same group twice, a clashing group and leaving twice", async () => {
    const client = await demo();
    const full = await groupByTitle(client, "OS midterm prep");
    assert.equal(full.joinState, "full");
    const fullTry = await client.post(`/api/groups/${full.id}/members`);
    assert.equal(fullTry.status, 409);
    assert.equal(fullTry.body.error.code, "group_full");

    const cloud = await groupByTitle(client, "Cloud project planning");        // Tuesday 17:00-18:00
    assert.equal((await client.post(`/api/groups/${cloud.id}/members`)).status, 201);
    const twice = await client.post(`/api/groups/${cloud.id}/members`);
    assert.equal(twice.body.error.code, "already_member");

    const exam = await groupByTitle(client, "Exam revision circle");           // Tuesday 17:30-18:30
    assert.equal(exam.joinState, "clash");
    const clash = await client.post(`/api/groups/${exam.id}/members`);
    assert.equal(clash.status, 409);
    assert.equal(clash.body.error.code, "schedule_clash");

    assert.equal((await client.delete(`/api/groups/${cloud.id}/members/me`)).status, 200);
    const leaveTwice = await client.delete(`/api/groups/${cloud.id}/members/me`);
    assert.equal(leaveTwice.status, 409);
    assert.equal(leaveTwice.body.error.code, "not_member");
  });

  it("gives the last seat to exactly one of several people asking at the same moment", async () => {
    const owner = await demo();
    const created = (await owner.post("/api/groups", validGroup({ capacity: 2 }))).body.data.group;   // one seat left
    const people = [];
    for (let i = 0; i < 6; i += 1) {
      const person = newClient();
      await person.register(`racer${i}`, `Racer ${i}`);
      people.push(person);
    }
    const results = await Promise.all(people.map((person) => person.post(`/api/groups/${created.id}/members`)));
    const statuses = results.map((res) => res.status).sort();
    assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409]);
    const stored = await Group.findById(created.id).lean();
    assert.equal(stored.members.length, 2);   // never more members than seats
  });

  it("never leaves one person in two clashing groups, even when both joins arrive together", async () => {
    const client = await demo();
    const cloud = await groupByTitle(client, "Cloud project planning");        // Tuesday 17:00-18:00
    const exam = await groupByTitle(client, "Exam revision circle");           // Tuesday 17:30-18:30
    const user = await User.findOne({ username: "demo" });

    for (let round = 0; round < 8; round += 1) {
      await Group.updateMany({ _id: { $in: [cloud.id, exam.id] } }, { $pull: { members: user._id } });
      const results = await Promise.all([
        client.post(`/api/groups/${cloud.id}/members`),
        client.post(`/api/groups/${exam.id}/members`),
      ]);
      const inBoth = (await Group.countDocuments({ _id: { $in: [cloud.id, exam.id] }, members: user._id })) === 2;
      assert.equal(inBoth, false, `round ${round}: joined both clashing groups (${results.map((r) => r.status)})`);
      assert.ok(results.every((res) => [201, 409].includes(res.status)));
    }
  });
});

describe("races on writes", () => {
  it("lets only one of two people create the same group at the same moment", async () => {
    const one = newClient(); await one.register("creator1", "Creator One");
    const two = newClient(); await two.register("creator2", "Creator Two");
    const results = await Promise.all([one.post("/api/groups", validGroup()), two.post("/api/groups", validGroup())]);
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);   // never a 500 from the unique index
    assert.equal(await Group.countDocuments({ course: "CS 344", day: "Monday", startTime: "10:00" }), 1);
  });

  it("lets only one of two registrations with the same username succeed", async () => {
    const results = await Promise.all([newClient().register("twin", "Twin One"), newClient().register("TWIN", "Twin Two")]);
    assert.deepEqual(results.map((res) => res.status).sort(), [201, 409]);
  });

  it("keeps the calendar file valid when titles and places contain commas, semicolons and long text", async () => {
    const client = await demo();
    const long = "A long, awkward; title with a backslash \\ and enough words to need folding onto a second line";
    await client.post("/api/groups", validGroup({ title: long.slice(0, 60), location: "Room 1, Block B; ground floor" }));
    const res = await client.get("/api/me/schedule.ics");
    assert.ok(res.text.endsWith("\r\n"));
    for (const line of res.text.split("\r\n")) assert.ok(line.length <= 75, `line too long: ${line.length}`);
    assert.match(res.text, /LOCATION:Room 1\\, Block B\\; ground floor/);
  });
});

describe("my schedule (new in Assignment 3)", () => {
  it("lays out the joined groups by weekday with a summary", async () => {
    const client = await demo();
    const web = await groupByTitle(client, "Web Engineering revision");
    const js = await groupByTitle(client, "JavaScript practice night");
    await client.post(`/api/groups/${web.id}/members`);
    await client.post(`/api/groups/${js.id}/members`);

    const res = await client.get("/api/me/schedule");
    assert.equal(res.status, 200);
    const { days, summary } = res.body.data;
    assert.equal(days.length, 7);
    assert.equal(days[1].day, "Tuesday");
    assert.equal(days[1].sessions[0].title, "Web Engineering revision");
    assert.equal(summary.groups, 2);
    assert.equal(summary.totalMinutes, 90 + 60);
    assert.equal(summary.onlineGroups, 1);
    assert.equal(summary.busiestDay, "Tuesday");
    assert.deepEqual(summary.freeDays, ["Monday", "Wednesday", "Friday", "Saturday", "Sunday"]);
  });

  it("exports a calendar file with one weekly event per group", async () => {
    const client = await demo();
    const web = await groupByTitle(client, "Web Engineering revision");
    await client.post(`/api/groups/${web.id}/members`);
    const res = await client.get("/api/me/schedule.ics");
    assert.equal(res.status, 200);
    assert.match(res.headers["content-type"], /text\/calendar/);
    assert.match(res.headers["content-disposition"], /attachment/);
    assert.match(res.text, /BEGIN:VCALENDAR/);
    assert.equal((res.text.match(/BEGIN:VEVENT/g) || []).length, 1);
    assert.match(res.text, /RRULE:FREQ=WEEKLY/);
    assert.match(res.text, /SUMMARY:CS 344: Web Engineering revision/);
    assert.match(res.text, /DTSTART:\d{8}T160000/);
    assert.match(res.text, /DTEND:\d{8}T173000/);
  });

  it("is only for logged-in users", async () => {
    assert.equal((await request(app).get("/api/me/schedule")).status, 401);
    assert.equal((await request(app).get("/api/me/schedule.ics")).status, 401);
  });
});

describe("unauthorized and invalid operations", () => {
  it("returns 401 for every protected route when logged out", async () => {
    const list = await request(app).get("/api/groups");
    const id = list.body.data.groups[0].id;
    const calls = [
      request(app).post("/api/groups").send(validGroup()),
      request(app).put(`/api/groups/${id}`).send(validGroup()),
      request(app).delete(`/api/groups/${id}`),
      request(app).post(`/api/groups/${id}/members`),
      request(app).delete(`/api/groups/${id}/members/me`),
      request(app).get("/api/admin/stats"),
    ];
    for (const res of await Promise.all(calls)) assert.equal(res.status, 401);
  });

  it("returns 403 when editing or deleting someone else's group, and changes nothing", async () => {
    const client = await demo();
    const other = await groupByTitle(client, "Web Engineering revision");
    assert.equal(other.canManage, false);

    const put = await client.put(`/api/groups/${other.id}`, validGroup({ title: "Hijacked title" }));
    assert.equal(put.status, 403);
    const del = await client.delete(`/api/groups/${other.id}`);
    assert.equal(del.status, 403);

    const after = await groupByTitle(client, "Web Engineering revision");
    assert.ok(after, "the group must still exist with its old title");
  });

  it("checks permission before validation, so an outsider learns nothing about their data", async () => {
    const client = await demo();
    const other = await groupByTitle(client, "Web Engineering revision");
    const res = await client.put(`/api/groups/${other.id}`, { title: "" });
    assert.equal(res.status, 403);
  });

  it("requires the CSRF token on changes", async () => {
    const client = await demo();
    const noToken = await client.agent.post("/api/groups").send(validGroup());
    assert.equal(noToken.status, 403);
    assert.equal(noToken.body.error.code, "csrf_invalid");
    const wrongToken = await client.agent.post("/api/groups").set("X-CSRF-Token", "0".repeat(48)).send(validGroup());
    assert.equal(wrongToken.status, 403);
    assert.equal((await client.post("/api/groups", validGroup())).status, 201);   // the real token works
  });

  it("rejects an old token after logging in again as someone else", async () => {
    const first = await demo();
    const stale = first.csrf;
    const relogin = await first.agent.post("/api/auth/login").set("X-CSRF-Token", stale).send({ username: "admin", password: ADMIN_PASSWORD });
    assert.equal(relogin.status, 200);   // new session, new token
    assert.notEqual(relogin.body.data.csrfToken, stale);
    const res = await first.agent.post("/api/groups").set("X-CSRF-Token", stale).send(validGroup());
    assert.equal(res.status, 403);
    const fresh = await first.agent.post("/api/groups").set("X-CSRF-Token", relogin.body.data.csrfToken).send(validGroup());
    assert.equal(fresh.status, 201);
  });

  it("refuses changes that come from another website", async () => {
    const client = await demo();
    const res = await client.agent.post("/api/groups").set("Origin", "https://evil.example").set("X-CSRF-Token", client.csrf).send(validGroup());
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, "bad_origin");
    const ok = await client.agent.post("/api/groups").set("Origin", "http://localhost:5173").set("X-CSRF-Token", client.csrf).send(validGroup());
    assert.equal(ok.status, 201);
  });

  it("refuses bodies that are not JSON, broken JSON and oversized JSON", async () => {
    const client = await demo();
    const text = await client.agent.post("/api/groups").set("X-CSRF-Token", client.csrf).set("Content-Type", "text/plain").send("title=hello");
    assert.equal(text.status, 415);
    const broken = await client.agent.post("/api/groups").set("X-CSRF-Token", client.csrf).set("Content-Type", "application/json").send("{\"title\": ");
    assert.equal(broken.status, 400);
    assert.equal(broken.body.error.code, "bad_json");
    const huge = await client.agent.post("/api/groups").set("X-CSRF-Token", client.csrf).send(validGroup({ title: "x".repeat(20000) }));
    assert.equal(huge.status, 413);
    const array = await client.post("/api/groups", [1, 2, 3]);
    assert.equal(array.status, 422);
  });
});

describe("roles", () => {
  it("lets an admin edit and delete any group", async () => {
    const boss = await admin();
    const target = await groupByTitle(boss, "Web Engineering revision");
    assert.equal(target.canManage, true);
    assert.equal(target.isOwner, false);

    const edit = await boss.put(`/api/groups/${target.id}`, validGroup({ course: "CS 344", title: "Edited by an admin", day: "Tuesday", time: "16:00", duration: 90, location: "SEECS library, table 3", capacity: 5 }));
    assert.equal(edit.status, 200);
    assert.equal(edit.body.data.group.title, "Edited by an admin");

    const del = await boss.delete(`/api/groups/${target.id}`);
    assert.equal(del.status, 200);
  });

  it("keeps the permission rules for admins too (validation still applies)", async () => {
    const boss = await admin();
    const target = await groupByTitle(boss, "Web Engineering revision");
    const res = await boss.put(`/api/groups/${target.id}`, validGroup({ capacity: 1 }));
    assert.equal(res.status, 422);
  });

  it("shows admin statistics only to admins", async () => {
    const student = await demo();
    const denied = await student.get("/api/admin/stats");
    assert.equal(denied.status, 403);

    const boss = await admin();
    const res = await boss.get("/api/admin/stats");
    assert.equal(res.status, 200);
    const stats = res.body.data;
    assert.equal(stats.groups, 6);
    assert.equal(stats.users, 12 + 2);   // 12 sample members, plus the demo and admin accounts
    assert.equal(stats.memberships, 2 + 3 + 3 + 1 + 2 + 1);
    assert.equal(stats.openSeats, 19);
    assert.equal(stats.fullGroups, 1);
    const cs344 = stats.byCourse.find((row) => row.course === "CS 344");
    assert.equal(cs344.groups, 2);
    assert.equal(cs344.fillPercent, Math.round((3 / 11) * 100));
    assert.equal(stats.byDay.find((row) => row.day === "Tuesday").groups, 3);
  });

  it("applies a role change on the next request, without logging in again", async () => {
    const client = await demo();
    assert.equal((await client.get("/api/admin/stats")).status, 403);
    await User.updateOne({ username: "demo" }, { role: "admin" });
    assert.equal((await client.get("/api/admin/stats")).status, 200);
  });
});
