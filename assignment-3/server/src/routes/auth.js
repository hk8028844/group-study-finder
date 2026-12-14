import bcrypt from "bcryptjs";
import { Router } from "express";
import { ApiError } from "../lib/ApiError.js";
import { validateLogin, validateRegistration } from "../lib/validate.js";
import { User } from "../models/User.js";
import { LoginAttempt, MAX_FAILED_ATTEMPTS, LOCKOUT_WINDOW_SECONDS } from "../models/LoginAttempt.js";
import { clearSessionCookie, issueToken, setSessionCookie } from "../middleware/security.js";

const publicUser = (user) => ({ id: String(user._id), username: user.username, displayName: user.displayName, role: user.role });

// Compared against when the username does not exist, so a missing user takes as long as a wrong password.
let dummyHash;

export function authRoutes(config) {
  const router = Router();
  const wrap = (handler) => (req, res, next) => handler(req, res).catch(next);

  router.post("/register", wrap(async (req, res) => {
    // Only these three fields are read. A "role" in the body is ignored, so nobody can make themselves an admin.
    const data = validateRegistration(req.body);
    const passwordHash = await bcrypt.hash(data.password, config.bcryptRounds);

    let user;
    try {
      user = await User.create({ username: data.username, displayName: data.displayName, passwordHash, role: "student" });
    } catch (error) {
      if (error?.code === 11000) {
        const message = "That username is already taken.";
        throw new ApiError(409, "username_taken", message, { username: message });
      }
      throw error;
    }

    const { token, csrf } = issueToken(config, user);
    setSessionCookie(config, res, token);
    res.status(201).json({ ok: true, data: { user: publicUser(user), csrfToken: csrf } });
  }));

  router.post("/login", wrap(async (req, res) => {
    const { username, password } = validateLogin(req.body);
    const key = username.toLowerCase();

    const since = new Date(Date.now() - LOCKOUT_WINDOW_SECONDS * 1000);
    if ((await LoginAttempt.countDocuments({ username: key, at: { $gte: since } })) >= MAX_FAILED_ATTEMPTS) {
      throw new ApiError(429, "too_many_attempts", "Too many failed log-ins. Wait ten minutes and try again.");
    }

    // The collation makes the lookup case-insensitive, like the unique index.
    const user = await User.findOne({ username }).collation({ locale: "en", strength: 2 }).select("+passwordHash");
    dummyHash ??= await bcrypt.hash("not-a-real-password", config.bcryptRounds);
    const valid = await bcrypt.compare(password, user ? user.passwordHash : dummyHash);

    if (!user || !valid) {
      await LoginAttempt.create({ username: key });
      throw new ApiError(401, "bad_credentials", "Incorrect username or password.");
    }

    await LoginAttempt.deleteMany({ username: key });
    const { token, csrf } = issueToken(config, user);
    setSessionCookie(config, res, token);
    res.json({ ok: true, data: { user: publicUser(user), csrfToken: csrf } });
  }));

  router.post("/logout", (_req, res) => {
    clearSessionCookie(config, res);
    res.json({ ok: true, data: { loggedOut: true } });
  });

  // Who am I? Also hands the page its CSRF token (or null for a guest).
  router.get("/me", (req, res) => {
    res.json({ ok: true, data: { user: req.user ? publicUser(req.user) : null, csrfToken: req.user ? req.csrf : null } });
  });

  return router;
}
