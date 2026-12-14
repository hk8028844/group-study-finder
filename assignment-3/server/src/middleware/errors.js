import { ApiError } from "../lib/ApiError.js";

export function notFoundHandler(_req, _res, next) {
  next(new ApiError(404, "not_found", "There is nothing at this address."));
}

// Last stop for every error: expected ones keep their status and message, anything else becomes a plain 500.
export function errorHandler(error, req, res, _next) {
  if (error instanceof ApiError) {
    return res.status(error.status).json({
      ok: false,
      error: { code: error.code, message: error.message, ...(error.fields ? { fields: error.fields } : {}) },
    });
  }
  if (error?.type === "entity.parse.failed") {
    return res.status(400).json({ ok: false, error: { code: "bad_json", message: "The request body is not valid JSON." } });
  }
  if (error?.type === "entity.too.large") {
    return res.status(413).json({ ok: false, error: { code: "too_large", message: "The request body is too large." } });
  }
  // Unexpected: log it for the developer, tell the visitor nothing about the inside of the server.
  if (process.env.NODE_ENV !== "test") console.error(`${req.method} ${req.originalUrl}`, error);
  res.status(500).json({ ok: false, error: { code: "server_error", message: "Something went wrong on the server." } });
}
