import { ApiError } from "./ApiError.js";
import { DAYS, MODES, DURATIONS, MIN_CAPACITY, MAX_CAPACITY, toMinutes } from "./time.js";

/*
  Server-side validation. This is the Assignment 2 Validator.php rewritten in JavaScript, with the
  same rules and the same messages, so the two versions behave the same. The browser checks are
  only a convenience; everything that matters is checked again here.

  Every function accepts unknown input and never trusts its type: a field that should be a string
  but arrives as an object (for example { "$ne": null }) is rejected, which also stops NoSQL
  operator injection.
*/

const hasControlCharacters = (value) => /[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(value);
const length = (value) => [...value].length;   // characters, not UTF-16 units

/** Trim, collapse runs of whitespace. Returns null if the value is not text. */
function text(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "number") value = String(value);
  if (typeof value !== "string") return null;
  return value.replace(/\s+/gu, " ").trim();
}

function wholeNumber(value) {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value === "string" && /^\d{1,4}$/.test(value.trim())) return Number(value.trim());
  return null;
}

function fail(fields, message = "Please correct the highlighted fields.") {
  throw new ApiError(422, "validation_failed", message, fields);
}

export function validateGroup(input) {
  const errors = {};
  const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};

  let course = text(body.course);
  course = course === null ? null : course.toUpperCase();
  if (course === null || course === "") {
    errors.course = "Enter the course, for example CS 344.";
  } else if (!/^[A-Z0-9][A-Z0-9 -]{1,19}$/.test(course)) {
    errors.course = "The course must be 2 to 20 characters: letters, numbers, spaces or hyphens.";
  }

  const title = text(body.title);
  if (title === null || length(title) < 5 || length(title) > 60) {
    errors.title = "The title must be 5 to 60 characters long. Extra spaces do not count.";
  } else if (hasControlCharacters(title)) {
    errors.title = "The title contains characters that are not allowed.";
  }

  const day = body.day;
  if (typeof day !== "string" || !DAYS.includes(day)) errors.day = "Choose a meeting day.";

  const time = text(body.time);
  if (time === null || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = "Choose a start time, for example 16:30.";

  const duration = wholeNumber(body.duration);
  if (duration === null || !DURATIONS.includes(duration)) {
    errors.duration = "Choose how long the session lasts.";
  } else if (!errors.time && toMinutes(time) + duration > 24 * 60) {
    errors.duration = "This session would run past midnight. Choose an earlier start or a shorter session.";
  }

  const mode = body.mode;
  if (typeof mode !== "string" || !MODES.includes(mode)) errors.mode = "Choose on campus or online.";

  const location = text(body.location);
  if (location === null || location === "") {
    errors.location = "Enter where the group will meet.";
  } else if (length(location) > 80) {
    errors.location = "The location can be at most 80 characters.";
  } else if (hasControlCharacters(location)) {
    errors.location = "The location contains characters that are not allowed.";
  }

  const capacity = wholeNumber(body.capacity);
  if (capacity === null || capacity < MIN_CAPACITY || capacity > MAX_CAPACITY) {
    errors.capacity = `Capacity must be a whole number from ${MIN_CAPACITY} to ${MAX_CAPACITY}.`;
  }

  if (Object.keys(errors).length > 0) fail(errors);
  return { course, title, day, time, duration, mode, location, capacity };
}

export function validateRegistration(input) {
  const errors = {};
  const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};

  const username = text(body.username);
  if (username === null || !/^[A-Za-z0-9_]{3,20}$/.test(username)) errors.username = "Use 3 to 20 letters, numbers or underscores.";

  const displayName = text(body.displayName);
  if (displayName === null || length(displayName) < 2 || length(displayName) > 30) {
    errors.displayName = "Your name must be 2 to 30 characters long.";
  } else if (hasControlCharacters(displayName)) {
    errors.displayName = "Your name contains characters that are not allowed.";
  }

  const password = body.password;
  // bcrypt only reads the first 72 bytes, so longer passwords are refused instead of silently cut.
  if (typeof password !== "string" || Buffer.byteLength(password) < 8 || Buffer.byteLength(password) > 72) {
    errors.password = "The password must be 8 to 72 characters long.";
  } else if (typeof username === "string" && password.toLowerCase() === username.toLowerCase()) {
    errors.password = "The password cannot be the same as the username.";
  }

  if (Object.keys(errors).length > 0) fail(errors);
  return { username, displayName, password };
}

export function validateLogin(input) {
  const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  // Only plain strings are accepted, so { "username": { "$ne": null } } never reaches the database.
  if (typeof body.username !== "string" || typeof body.password !== "string" || body.username === "" || body.password === "") {
    fail({}, "Enter your username and password.");
  }
  if (body.username.length > 40 || body.password.length > 200) {
    fail({}, "Enter your username and password.");
  }
  return { username: body.username.trim(), password: body.password };
}

export function validateFilters(query) {
  const errors = {};
  const source = query && typeof query === "object" ? query : {};

  const q = text(source.q ?? "");
  if (q === null || length(q) > 60) errors.q = "The search text can be at most 60 characters.";

  const course = text(source.course ?? "");
  if (course === null || length(course) > 20) errors.course = "The course filter is not valid.";

  const day = source.day ?? "";
  if (typeof day !== "string" || (day !== "" && !DAYS.includes(day))) errors.day = "The day filter is not valid.";

  const mode = source.mode ?? "";
  if (typeof mode !== "string" || (mode !== "" && !MODES.includes(mode))) errors.mode = "The mode filter is not valid.";

  if (Object.keys(errors).length > 0) fail(errors, "One of the search filters is not valid.");
  return { q, course, day, mode };
}
