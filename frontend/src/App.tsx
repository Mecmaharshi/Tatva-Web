import { useCallback, useEffect, useState } from "react";

import { ApiError, getSession, logout } from "./api";
import { LoginForm } from "./LoginForm";

type Auth =
  | { status: "checking" }
  | { status: "unreachable" }
  | { status: "signedOut" }
  | { status: "signedIn"; csrfToken: string };

export function App() {
  const [auth, setAuth] = useState<Auth>({ status: "checking" });

  const checkSession = useCallback(() => {
    getSession().then(
      (session) => setAuth({ status: "signedIn", csrfToken: session.csrf_token }),
      (error: unknown) =>
        setAuth(error instanceof ApiError && error.status === 401 ? { status: "signedOut" } : { status: "unreachable" }),
    );
  }, []);

  useEffect(checkSession, [checkSession]);

  switch (auth.status) {
    case "checking":
      return <main className="centered">Loading…</main>;
    case "unreachable":
      return (
        <main className="centered">
          <div className="card">
            <p role="alert">The server did not respond. Is it running?</p>
            <button
              onClick={() => {
                setAuth({ status: "checking" });
                checkSession();
              }}
            >
              Try again
            </button>
          </div>
        </main>
      );
    case "signedOut":
      return <LoginForm onLoggedIn={(csrfToken) => setAuth({ status: "signedIn", csrfToken })} />;
    case "signedIn":
      return (
        <>
          <header className="topbar">
            <span>Personal web app</span>
            <button
              onClick={() => {
                // Ending the server session can fail only if it has already ended; sign out either way.
                logout(auth.csrfToken).finally(() => setAuth({ status: "signedOut" }));
              }}
            >
              Sign out
            </button>
          </header>
          <main className="content">
            <p>Signed in.</p>
          </main>
        </>
      );
  }
}
