import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { App } from "./App";

type Route = { status: number; body?: unknown };

/** Stub fetch with one queued response per "METHOD path", consumed in order. */
function stubServer(routes: Record<string, Route[]>) {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${path}`;
    const next = routes[key]?.shift();
    if (!next) throw new Error(`Unexpected request: ${key}`);
    return next.body === undefined ? new Response(null, { status: next.status }) : Response.json(next.body, next);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function signIn(password: string) {
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("App", () => {
  it("shows the sign-in form when there is no session", async () => {
    stubServer({ "GET /api/auth/session": [{ status: 401, body: { detail: "Not logged in." } }] });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
  });

  it("goes straight in when a session exists", async () => {
    stubServer({ "GET /api/auth/session": [{ status: 200, body: { csrf_token: "t" } }] });
    render(<App />);
    expect(await screen.findByText("Signed in.")).toBeTruthy();
  });

  it("says so when the server cannot be reached", async () => {
    stubServer({ "GET /api/auth/session": [{ status: 502 }] });
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("did not respond");
  });

  it("shows the server's message for a wrong password", async () => {
    stubServer({
      "GET /api/auth/session": [{ status: 401 }],
      "POST /api/auth/login": [{ status: 401, body: { detail: "Wrong password." } }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Sign in" });
    signIn("nope");
    expect((await screen.findByRole("alert")).textContent).toBe("Wrong password.");
    expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("");
  });

  it("signs in, then signs out with the CSRF token", async () => {
    const fetchMock = stubServer({
      "GET /api/auth/session": [{ status: 401 }],
      "POST /api/auth/login": [{ status: 200, body: { csrf_token: "csrf-1" } }],
      "POST /api/auth/logout": [{ status: 204 }],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Sign in" });
    signIn("correct horse battery staple");
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();

    const logoutCall = fetchMock.mock.calls.find(([path]) => path === "/api/auth/logout")!;
    expect((logoutCall[1]!.headers as Record<string, string>)["X-CSRF-Token"]).toBe("csrf-1");
  });
});
