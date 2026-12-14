/*
  The only file that calls fetch(). Every reply from the Express API has the same shape:
    { ok: true, data }   or   { ok: false, error: { code, message, fields? } }
  request() returns `data`, or throws one ApiError, so every screen handles problems the same way.
*/

export class ApiError extends Error {
  constructor(status, code, message, fields = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;   // HTTP status, or 0 when the server could not be reached
    this.code = code;
    this.fields = fields;   // { fieldName: message } for validation problems
  }
}

// The session token the server gave us. It lives in memory only (never in storage) and is sent
// with every change as the X-CSRF-Token header.
let csrfToken = null;
let refreshSession = null;

export function setCsrfToken(token) {
  csrfToken = token;
}

/** The auth context registers a function that re-reads the session (and so the token). */
export function onSessionExpired(callback) {
  refreshSession = callback;
}

async function send(path, { method = "GET", body, signal } = {}) {
  const headers = { Accept: "application/json" };
  if (method !== "GET" && csrfToken) headers["X-CSRF-Token"] = csrfToken;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      signal,
      credentials: "same-origin",
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new ApiError(0, "network", "Could not reach the server. Check your connection and try again.");
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (error) {
    if (error.name === "AbortError") throw error;   // otherwise the reply was not JSON; handled below
  }

  if (!response.ok || !payload || payload.ok !== true) {
    const problem = payload?.error ?? {};
    throw new ApiError(
      response.status,
      problem.code || "unexpected",
      problem.message || `The server sent an unexpected reply (status ${response.status}).`,
      problem.fields || {},
    );
  }
  return payload.data;
}

/** Same as send(), but if the session token is stale it fetches a fresh one and tries once more. */
export async function request(path, options = {}) {
  try {
    return await send(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.code === "csrf_invalid" && refreshSession) {
      await refreshSession();
      return send(path, options);
    }
    throw error;
  }
}

export const api = {
  me: () => request("/api/auth/me"),
  login: (username, password) => request("/api/auth/login", { method: "POST", body: { username, password } }),
  register: (values) => request("/api/auth/register", { method: "POST", body: values }),
  logout: () => request("/api/auth/logout", { method: "POST" }),

  listGroups: (query, signal) => request(`/api/groups${query ? `?${query}` : ""}`, { signal }),
  getGroup: (id, signal) => request(`/api/groups/${encodeURIComponent(id)}`, { signal }),
  createGroup: (values) => request("/api/groups", { method: "POST", body: values }),
  updateGroup: (id, values) => request(`/api/groups/${encodeURIComponent(id)}`, { method: "PUT", body: values }),
  deleteGroup: (id) => request(`/api/groups/${encodeURIComponent(id)}`, { method: "DELETE" }),
  joinGroup: (id) => request(`/api/groups/${encodeURIComponent(id)}/members`, { method: "POST" }),
  leaveGroup: (id) => request(`/api/groups/${encodeURIComponent(id)}/members/me`, { method: "DELETE" }),

  mySchedule: (signal) => request("/api/me/schedule", { signal }),
  adminStats: (signal) => request("/api/admin/stats", { signal }),
};
