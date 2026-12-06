// Calls to the backend's JSON API. Writes carry the session's CSRF token (ADR 0004).

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  csrfToken?: string;
};

const SAFE_METHODS = new Set(["GET", "HEAD"]);

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (!SAFE_METHODS.has(method) && options.csrfToken) headers["X-CSRF-Token"] = options.csrfToken;

  const response = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response));
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "detail" in data && typeof data.detail === "string") {
      return data.detail;
    }
  } catch {
    // Not JSON: fall through to a generic message.
  }
  return `Request failed (${response.status}).`;
}

export type SessionInfo = { csrf_token: string };

export const getSession = () => apiFetch<SessionInfo>("/api/auth/session");

export const login = (password: string) =>
  apiFetch<SessionInfo>("/api/auth/login", { method: "POST", body: { password } });

export const logout = (csrfToken: string) =>
  apiFetch<void>("/api/auth/logout", { method: "POST", csrfToken });
