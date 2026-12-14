import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { ApiError } from "../lib/ApiError.js";
import { User } from "../models/User.js";

export const COOKIE_NAME = "sgf_token";
const UNSAFE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Origin check. A browser always sends an Origin header on a cross-site POST, PUT or DELETE.
 * If it is there and is not one of ours, the request is refused. Requests with no Origin
 * (curl, the tests) are allowed because they are not a browser being tricked by another site.
 */
export function originCheck(config) {
  return (req, _res, next) => {
    const origin = req.get("origin");
    if (UNSAFE.has(req.method) && origin) {
      const sameHost = (() => {
        try {
          return new URL(origin).host === req.get("host");
        } catch {
          return false;
        }
      })();
      if (!sameHost && !config.allowedOrigins.includes(origin)) {
        return next(new ApiError(403, "bad_origin", "This request came from an origin that is not allowed."));
      }
    }
    next();
  };
}

/** Bodies must be JSON. Together with the CSRF header this closes the "simple form post" route. */
export function requireJson(req, _res, next) {
  const hasBody = Number(req.get("content-length") || 0) > 0 || req.get("transfer-encoding");
  if (UNSAFE.has(req.method) && hasBody && !req.is("application/json")) {
    return next(new ApiError(415, "unsupported_media_type", "Send the request body as JSON."));
  }
  next();
}

export function issueToken(config, user) {
  const csrf = crypto.randomBytes(24).toString("hex");
  const token = jwt.sign({ csrf }, config.jwtSecret, {
    algorithm: "HS256",
    subject: String(user._id),
    expiresIn: `${config.sessionHours}h`,
  });
  return { token, csrf };
}

export function setSessionCookie(config, res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,                 // JavaScript on the page cannot read it
    sameSite: "lax",                // not sent with cross-site POSTs
    secure: config.secureCookies,   // HTTPS only in production
    maxAge: config.sessionHours * 3600 * 1000,
    path: "/",
  });
}

export function clearSessionCookie(config, res) {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: "lax", secure: config.secureCookies, path: "/" });
}

/**
 * Reads the cookie on every request. If it holds a valid token, the user is loaded from the
 * database (so a deleted user or a changed role takes effect immediately) and put on req.user.
 * A bad or expired token is treated like no token.
 */
export function loadUser(config) {
  return async (req, _res, next) => {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (!token) return next();

      let payload;
      try {
        payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
      } catch {
        return next();
      }
      const user = await User.findById(payload.sub).lean();
      if (user) {
        req.user = user;
        req.csrf = payload.csrf;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new ApiError(401, "unauthenticated", "Please log in first."));
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, "unauthenticated", "Please log in first."));
    if (!roles.includes(req.user.role)) return next(new ApiError(403, "forbidden", "You do not have permission to do that."));
    next();
  };
}

/** Logged-in users must prove the request comes from our page by sending the token from /api/auth/me. */
export function requireCsrf(req, _res, next) {
  if (!UNSAFE.has(req.method) || !req.user) return next();
  const sent = Buffer.from(String(req.get("x-csrf-token") || ""));
  const expected = Buffer.from(String(req.csrf || ""));
  if (sent.length !== expected.length || !crypto.timingSafeEqual(sent, expected)) {
    return next(new ApiError(403, "csrf_invalid", "Your session token is missing or has expired. Please try again."));
  }
  next();
}
