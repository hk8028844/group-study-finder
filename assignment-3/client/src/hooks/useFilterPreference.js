import { DAYS, MODES } from "../constants.js";

// The only thing kept in browser storage: a non-sensitive "remember my filters" choice.
const KEY = "studyGroupFinder.filterPreference";

export function loadPreference() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!saved || saved.remember !== true) return null;
    return {
      course: typeof saved.course === "string" && /^[A-Za-z0-9 -]{0,20}$/.test(saved.course) ? saved.course : "",
      day: DAYS.includes(saved.day) ? saved.day : "",
      mode: MODES.includes(saved.mode) ? saved.mode : "",
    };
  } catch {
    return null;   // storage blocked, or the value was edited by hand
  }
}

export function savePreference(remember, filters) {
  try {
    if (remember) {
      localStorage.setItem(KEY, JSON.stringify({ remember: true, course: filters.course, day: filters.day, mode: filters.mode }));
    } else {
      localStorage.removeItem(KEY);
    }
  } catch {
    // Storage is unavailable (private mode, blocked). The page works fine without it.
  }
}
