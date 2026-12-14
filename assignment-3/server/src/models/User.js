import mongoose from "mongoose";

export const ROLES = ["student", "admin"];

/*
  PHP/SQLite table `users` -> MongoDB collection `users`.
  `role` is new in Assignment 3. It is never read from a request body (see routes/auth.js).
*/
const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 20,
      match: /^[A-Za-z0-9_]+$/,
    },
    displayName: { type: String, required: true, trim: true, minlength: 2, maxlength: 30 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "student", required: true },
  },
  { timestamps: true },
);

// Case-insensitive unique username (same behaviour as COLLATE NOCASE in the SQLite schema).
userSchema.index({ username: 1 }, { unique: true, collation: { locale: "en", strength: 2 } });

export const User = mongoose.model("User", userSchema);
