import mongoose from "mongoose";

export const LOCKOUT_WINDOW_SECONDS = 600;   // ten minutes
export const MAX_FAILED_ATTEMPTS = 5;

// Failed log-ins, used to slow down password guessing. MongoDB deletes old rows by itself (TTL index).
const loginAttemptSchema = new mongoose.Schema({
  username: { type: String, required: true, lowercase: true, index: true },
  at: { type: Date, required: true, default: Date.now, expires: LOCKOUT_WINDOW_SECONDS },
});

export const LoginAttempt = mongoose.model("LoginAttempt", loginAttemptSchema);
