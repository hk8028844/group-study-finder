import { Group } from "../models/Group.js";
import { DAYS, formatRange } from "../lib/time.js";

/*
  New in Assignment 3: "My schedule". Everything the user has joined, laid out by weekday,
  with a few numbers that help when planning a week.
*/

export async function mySchedule(user) {
  const groups = await Group.find({ members: user._id })
    .sort({ dayIndex: 1, startMinutes: 1 })
    .populate("owner", "displayName")
    .lean();

  const days = DAYS.map((day) => ({
    day,
    sessions: groups
      .filter((group) => group.day === day)
      .map((group) => ({
        id: String(group._id),
        course: group.course,
        title: group.title,
        time: group.startTime,
        duration: group.duration,
        timeRange: formatRange(group.startTime, group.duration),
        mode: group.mode,
        location: group.location,
        organiser: group.owner?.displayName ?? "Unknown",
        memberCount: group.members.length,
        capacity: group.capacity,
      })),
  }));

  const totalMinutes = groups.reduce((sum, group) => sum + group.duration, 0);
  const busiest = days.reduce((best, current) => (current.sessions.length > best.sessions.length ? current : best), days[0]);

  return {
    days,
    summary: {
      groups: groups.length,
      totalMinutes,
      onlineGroups: groups.filter((group) => group.mode === "Online").length,
      busiestDay: busiest.sessions.length > 0 ? busiest.day : null,
      freeDays: days.filter((day) => day.sessions.length === 0).map((day) => day.day),
    },
  };
}

// ---------- Calendar export (.ics) ----------

const escapeText = (value) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold long lines at 75 characters, as the iCalendar format requires. */
function fold(line) {
  const parts = [];
  let rest = line;
  while (rest.length > 75) {
    parts.push(rest.slice(0, 75));
    rest = " " + rest.slice(75);
  }
  parts.push(rest);
  return parts.join("\r\n");
}

const pad = (n) => String(n).padStart(2, "0");
const stamp = (date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;

/** Weekly repeating events with "floating" local times (no time zone), so they land at the same clock time anywhere. */
export async function scheduleCalendar(user, now = new Date()) {
  const { days } = await mySchedule(user);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Study Group Finder//CS344 Assignment 3//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:My study groups"];

  for (const [index, day] of days.entries()) {
    for (const session of day.sessions) {
      // Date of the next occurrence of this weekday (today counts), in local calendar terms.
      const first = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      first.setDate(first.getDate() + ((index + 1 - first.getDay() + 7) % 7));   // JS: Sunday = 0, our Monday = index 0

      const [hours, minutes] = session.time.split(":").map(Number);
      const start = new Date(first.getFullYear(), first.getMonth(), first.getDate(), hours, minutes);
      const end = new Date(start.getTime() + session.duration * 60000);
      const local = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

      lines.push(
        "BEGIN:VEVENT",
        `UID:${session.id}@study-group-finder`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART:${local(start)}`,
        `DTEND:${local(end)}`,
        "RRULE:FREQ=WEEKLY",
        fold(`SUMMARY:${escapeText(`${session.course}: ${session.title}`)}`),
        fold(`LOCATION:${escapeText(session.location)}`),
        fold(`DESCRIPTION:${escapeText(`${session.mode}. Organiser: ${session.organiser}.`)}`),
        "END:VEVENT",
      );
    }
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
