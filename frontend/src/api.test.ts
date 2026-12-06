import { describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "./api";

function stubFetch(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function sentHeaders(fetchMock: ReturnType<typeof stubFetch>): Record<string, string> {
  const init = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  return init[1].headers as Record<string, string>;
}

describe("apiFetch", () => {
  it("does not send the CSRF token on reads", async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }));
    await apiFetch("/api/x", { csrfToken: "token" });
    expect(sentHeaders(fetchMock)["X-CSRF-Token"]).toBeUndefined();
  });

  it("sends the CSRF token and JSON body on writes, with same-origin credentials", async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }));
    await apiFetch("/api/x", { method: "POST", body: { a: 1 }, csrfToken: "token" });
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/x");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBe('{"a":1}');
    expect(sentHeaders(fetchMock)["X-CSRF-Token"]).toBe("token");
    expect(sentHeaders(fetchMock)["Content-Type"]).toBe("application/json");
  });

  it("throws an ApiError carrying the server's detail", async () => {
    stubFetch(Response.json({ detail: "Wrong password." }, { status: 401 }));
    const error = await apiFetch("/api/x").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).message).toBe("Wrong password.");
  });

  it("falls back to a generic message when the error is not JSON", async () => {
    stubFetch(new Response("oops", { status: 500 }));
    await expect(apiFetch("/api/x")).rejects.toThrow("Request failed (500).");
  });
});
