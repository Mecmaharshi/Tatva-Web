import { useCallback, useEffect, useMemo, useState } from "react";

import {
  ApiError,
  getHealth,
  getOpenSession,
  listContexts,
  listProjects,
  listSubjects,
  type Context,
  type Project,
  type StudySession,
  type Subject,
} from "./api";
import { BackupsPage } from "./BackupsPage";
import { CaptureSheet, Dock } from "./Dock";
import { HomePage } from "./HomePage";
import { Icon } from "./icons";
import { ReportsPage } from "./ReportsPage";
import { StudyPage } from "./StudyPage";
import { ContextPage, DoneTodayPage, DuePage, InboxPage, ProjectPage, WaitingPage } from "./pages";
import { href, useRoute, type Route } from "./route";
import { AppDataContext, type AppData } from "./store";

type ServerState = "checking" | "unreachable" | "ready";

/** The backdrop behind the glass (ADR 0011): four drifting lights and a faint grain. The layer
 * moves slower than the page when scrolling. */
function Aurora() {
  return (
    <div className="aurora" aria-hidden="true">
      <div className="aurora-layer">
        <span />
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}

/** The page's title for the slim bar that appears once the real title has scrolled away. */
function routeTitle(route: Route, contexts: Context[], projects: Project[]): string {
  switch (route.page) {
    case "home":
      return "Home";
    case "inbox":
      return "Inbox";
    case "due":
      return "Due";
    case "waiting":
      return "Waiting";
    case "done":
      return "Done today";
    case "study":
      return "Study";
    case "reports":
      return "Reports";
    case "backups":
      return "Backups";
    case "context":
      return contexts.find((context) => context.id === route.id)?.name ?? "";
    case "project":
      return projects.find((project) => project.id === route.id)?.name ?? "";
  }
}

export function App() {
  return (
    <>
      <Aurora />
      <ServerCheck />
    </>
  );
}

function ServerCheck() {
  const [server, setServer] = useState<ServerState>("checking");

  const checkServer = useCallback(() => {
    getHealth().then(
      () => setServer("ready"),
      () => setServer("unreachable"),
    );
  }, []);

  useEffect(checkServer, [checkServer]);

  switch (server) {
    case "checking":
      return (
        <main className="centered">
          <div className="loader" role="status">
            <span className="brand-mark">
              <Icon name="spark" size={20} />
            </span>
            Loading…
          </div>
        </main>
      );
    case "unreachable":
      return (
        <main className="centered">
          <div className="card">
            <span className="card-icon">
              <Icon name="alert" size={24} />
            </span>
            <h1>Can't reach the server</h1>
            <p role="alert" className="hint">
              The server did not respond. Is it running?
            </p>
            <button
              className="primary"
              onClick={() => {
                setServer("checking");
                checkServer();
              }}
            >
              <Icon name="refresh" size={16} />
              Try again
            </button>
          </div>
        </main>
      );
    case "ready":
      return <Workspace />;
  }
}

function Workspace() {
  const route = useRoute();
  const [contexts, setContexts] = useState<Context[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [openSession, setOpenSession] = useState<StudySession | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const changed = useCallback(() => setDataVersion((version) => version + 1), []);
  const report = useCallback((caught: unknown) => {
    setError(caught instanceof ApiError ? caught.message : "The server did not respond. Is it running?");
  }, []);

  useEffect(() => {
    Promise.all([listContexts(), listProjects(), listSubjects(), getOpenSession()]).then(
      ([newContexts, newProjects, newSubjects, newOpenSession]) => {
        setContexts(newContexts);
        setProjects(newProjects);
        setSubjects(newSubjects);
        setOpenSession(newOpenSession);
      },
      report,
    );
  }, [dataVersion, report]);

  useEffect(() => setError(null), [route]);

  // Capture from anywhere: the dock's button, or Ctrl+K (Cmd+K on a Mac).
  const [capturing, setCapturing] = useState(false);
  const closeCapture = useCallback(() => setCapturing(false), []);
  useEffect(closeCapture, [route, closeCapture]);
  useEffect(() => {
    const openOnShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCapturing(true);
      }
    };
    window.addEventListener("keydown", openOnShortcut);
    return () => window.removeEventListener("keydown", openOnShortcut);
  }, []);

  const data = useMemo<AppData>(
    () => ({ contexts, projects, subjects, openSession, dataVersion, changed, report }),
    [contexts, projects, subjects, openSession, dataVersion, changed, report],
  );

  // The dock, the sheet and the toast are fixed, so they sit outside the page: its entrance
  // animation and the glass panels would otherwise become their containing block (ADR 0011).
  return (
    <AppDataContext.Provider value={data}>
      <main className="content">
        {/* Keyed by route, so each page rises in when it opens. */}
        <div className="page" key={href(route)}>
          <Page route={route} />
        </div>
      </main>
      {/* The title bar repeats the page's own title, so screen readers skip it. */}
      <div className="titlebar" aria-hidden="true">
        {routeTitle(route, contexts, projects)}
      </div>
      <div className="scroll-edge top" aria-hidden="true" />
      <div className="scroll-edge bottom" aria-hidden="true" />
      <Dock route={route} onCapture={() => setCapturing(true)} />
      {capturing && <CaptureSheet onClose={closeCapture} />}
      {error && (
        <div role="alert" className="toast">
          <Icon name="alert" size={18} />
          <span>{error}</span>
          <button type="button" className="ghost icon-button" aria-label="Dismiss" onClick={() => setError(null)}>
            <Icon name="x" size={16} />
          </button>
        </div>
      )}
    </AppDataContext.Provider>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case "home":
      return <HomePage />;
    case "inbox":
      return <InboxPage />;
    case "due":
      return <DuePage />;
    case "waiting":
      return <WaitingPage />;
    case "done":
      return <DoneTodayPage />;
    case "study":
      return <StudyPage />;
    case "reports":
      return <ReportsPage />;
    case "backups":
      return <BackupsPage />;
    case "context":
      return <ContextPage key={route.id} id={route.id} />;
    case "project":
      return <ProjectPage key={route.id} id={route.id} />;
  }
}
