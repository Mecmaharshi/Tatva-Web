import { useState, type FormEvent } from "react";

import { ApiError, login } from "./api";

type Props = { onLoggedIn: (csrfToken: string) => void };

export function LoginForm({ onLoggedIn }: Props) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await login(password);
      onLoggedIn(session.csrf_token);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "The server did not respond.");
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className="centered">
      <form className="card" onSubmit={submit}>
        <h1>Sign in</h1>
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
