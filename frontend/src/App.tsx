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
import { Icon } from "./icons";
import { ReportsPage } from "./ReportsPage";
import { StudyPage, TimerChip } from "./StudyPage";
import { ContextPage, DoneTodayPage, DuePage, InboxPage, ProjectPage, WaitingPage } from "./pages";
import { href, useRoute, type Route } from "./route";
import { Sidebar } from "./Sidebar";
import { AppDataContext, type AppData } from "./store";
import { CaptureForm } from "./TaskList";

type ServerState = "checking" | "unreachable" | "ready";

export function App() {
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

  const data = useMemo<AppData>(
    () => ({ contexts, projects, subjects, openSession, dataVersion, changed, report }),
    [contexts, projects, subjects, openSession, dataVersion, changed, report],
  );

  return (
    <AppDataContext.Provider value={data}>
      <div className="layout">
        <Sidebar route={route} />
        <div className="main">
          <header className="topbar">
            <CaptureForm placeholder="Capture a task to the inbox…" />
            <TimerChip />
          </header>
          {error && (
            <div role="alert" className="banner">
              <Icon name="alert" size={18} />
              <span>{error}</span>
              <button type="button" className="ghost icon-button" aria-label="Dismiss" onClick={() => setError(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
          )}
          <main className="content">
            {/* Keyed by route, so each page fades in when it opens. */}
            <div className="page" key={href(route)}>
              <Page route={route} />
            </div>
          </main>
        </div>
      </div>
    </AppDataContext.Provider>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.page) {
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
