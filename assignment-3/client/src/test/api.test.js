import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, onSessionExpired, request, setCsrfToken } from "../api.js";

const reply = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

afterEach(() => vi.restoreAllMocks());

describe("request()", () => {
  it("returns the data part of a successful reply", async () => {
    vi.stubGlobal("fetch", vi.fn(() => reply(200, { ok: true, data: { hello: "world" } })));
    expect(await request("/api/x")).toEqual({ hello: "world" });
  });

  it("turns an error reply into an ApiError with status, code and field messages", async () => {
    vi.stubGlobal("fetch", vi.fn(() => reply(422, { ok: false, error: { code: "validation_failed", message: "Fix it.", fields: { title: "Too short" } } })));
    await expect(request("/api/x")).rejects.toMatchObject({ name: "ApiError", status: 422, code: "validation_failed", fields: { title: "Too short" } });
  });

  it("reports an unreachable server as status 0", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const error = await request("/api/x").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
  });

  it("copes with a reply that is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve({ ok: false, status: 502, json: () => Promise.reject(new SyntaxError("bad")) })));
    await expect(request("/api/x")).rejects.toMatchObject({ status: 502, code: "unexpected" });
  });

  it("sends the CSRF token on changes only, and JSON bodies with a content type", async () => {
    const fetchMock = vi.fn(() => reply(200, { ok: true, data: {} }));
    vi.stubGlobal("fetch", fetchMock);
    setCsrfToken("token-123");
    await request("/api/x");
    await request("/api/x", { method: "POST", body: { a: 1 } });
    const [, getInit] = fetchMock.mock.calls[0];
    const [, postInit] = fetchMock.mock.calls[1];
    expect(getInit.headers["X-CSRF-Token"]).toBeUndefined();
    expect(postInit.headers["X-CSRF-Token"]).toBe("token-123");
    expect(postInit.headers["Content-Type"]).toBe("application/json");
    expect(postInit.body).toBe('{"a":1}');
  });

  it("refreshes the session and retries once when the token has expired", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => reply(403, { ok: false, error: { code: "csrf_invalid", message: "expired" } }))
      .mockImplementationOnce(() => reply(200, { ok: true, data: { done: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const refresh = vi.fn(() => Promise.resolve());
    onSessionExpired(refresh);
    expect(await request("/api/x", { method: "POST" })).toEqual({ done: true });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
