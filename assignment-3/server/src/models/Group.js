import mongoose from "mongoose";
import { DAYS, MODES, DURATIONS, MIN_CAPACITY, MAX_CAPACITY } from "../lib/time.js";

/*
  PHP/SQLite tables `study_groups` + `memberships` -> ONE MongoDB collection `groups`.
  Members are a small array of user ids (at most `capacity`, so at most 12) instead of a join
  table. Seats left is still computed (capacity - members.length), never stored.

  dayIndex and startMinutes are worked out from day and startTime and stored so MongoDB can sort
  and compare them as numbers (see lib/time.js).
*/
const groupSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    course: { type: String, required: true, trim: true, uppercase: true, match: /^[A-Z0-9][A-Z0-9 -]{1,19}$/ },
    title: { type: String, required: true, trim: true, minlength: 5, maxlength: 60 },
    day: { type: String, required: true, enum: DAYS },
    dayIndex: { type: Number, required: true, min: 0, max: 6 },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    startMinutes: { type: Number, required: true, min: 0, max: 1439 },
    duration: { type: Number, required: true, enum: DURATIONS },
    mode: { type: String, required: true, enum: MODES },
    location: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    capacity: { type: Number, required: true, min: MIN_CAPACITY, max: MAX_CAPACITY, validate: Number.isInteger },
    members: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      validate: [
        { validator: (list) => new Set(list.map(String)).size === list.length, message: "A member can only be listed once." },
        {
          validator(list) {
            return list.length <= this.capacity;
          },
          message: "There are more members than seats.",
        },
      ],
    },
  },
  { timestamps: true },
);

groupSchema.index({ dayIndex: 1, startMinutes: 1 });
groupSchema.index({ course: 1 });
groupSchema.index({ members: 1 });

// The database refuses a second group with the same course, day, start time and location
// (location compared without regard to letter case), even if two requests arrive together.
groupSchema.index(
  { course: 1, day: 1, startTime: 1, location: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);

export const Group = mongoose.model("Group", groupSchema);
