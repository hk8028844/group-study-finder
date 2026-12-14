// Day and time helpers shared by the validator, the model and the services.

export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const MODES = ["On campus", "Online"];
export const DURATIONS = [30, 60, 90, 120, 180];
export const MIN_CAPACITY = 2;
export const MAX_CAPACITY = 12;

/** "16:30" -> 990 */
export function toMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/** "16:00" and 90 -> "16:00–17:30" */
export function formatRange(startTime, duration) {
  const end = toMinutes(startTime) + duration;
  const pad = (n) => String(n).padStart(2, "0");
  return `${startTime}\u2013${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
}

/**
 * Fields that are worked out from the others and stored next to them.
 * MongoDB can then sort and compare them as plain numbers.
 */
export function derive({ day, time }) {
  return { dayIndex: DAYS.indexOf(day), startMinutes: toMinutes(time) };
}

/**
 * Mongo filter for "meets on this day and overlaps the slot [start, start + duration)".
 * Two sessions overlap when each one starts before the other ends.
 */
export function overlapFilter(day, startMinutes, duration) {
  return {
    day,
    startMinutes: { $lt: startMinutes + duration },
    $expr: { $gt: [{ $add: ["$startMinutes", "$duration"] }, startMinutes] },
  };
}

/** Same rule in plain JavaScript, used when building the join state of many cards. */
export function overlaps(a, b) {
  return a.day === b.day && a.startMinutes < b.startMinutes + b.duration && b.startMinutes < a.startMinutes + a.duration;
}
