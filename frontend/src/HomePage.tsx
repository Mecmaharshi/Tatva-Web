// Home (ADR 0011): the hub, as a bento grid. A greeting and capture; task tiles with counts in the
// manner of Reminders' smart lists, as a 2×2 block beside the Study widget; then a folder per context
// listing its projects. Tiles, folders and project links morph into the pages they open.

import { useEffect, useState, type CSSProperties } from "react";

import { createContext as createWorkContext, getTaskCounts, type Context, type Project, type TaskCounts } from "./api";
import { AddForm, shared } from "./controls";
import { formatFullDate, hourInKolkata, todayInKolkata } from "./dates";
import { Icon, type IconName } from "./icons";
import { href } from "./route";
import { useApp, useWrite } from "./store";
import { StudyWidget } from "./StudyPage";
import { CaptureForm } from "./TaskList";

function greeting(): string {
  const hour = hourInKolkata();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

type Tile = {
  route: { page: "inbox" | "due" | "waiting" | "done" };
  label: string;
  icon: IconName;
  tone: string;
  count?: number;
  note?: string;
};

/** A count that counts up when it appears and when it changes (a CSS counter, ADR 0011). The number
 * is also in the text, for screen readers. */
function CountUp({ value }: { value?: number }) {
  if (value === undefined) return <span className="tile-count">–</span>;
  return (
    <span className="tile-count">
      <span className="count-up" aria-hidden="true" style={{ "--count": value } as CSSProperties} />
      <span className="visually-hidden">{value}</span>
    </span>
  );
}

export function HomePage() {
  const { contexts, projects, dataVersion, report } = useApp();
  const write = useWrite();
  const [counts, setCounts] = useState<TaskCounts | null>(null);

  useEffect(() => {
    let current = true;
    getTaskCounts().then((loaded) => current && setCounts(loaded), report);
    return () => {
      current = false;
    };
  }, [dataVersion, report]);

  const overdue = counts?.overdue ?? 0;
  const tiles: Tile[] = [
    { route: { page: "inbox" }, label: "Inbox", icon: "inbox", tone: "inbox", count: counts?.inbox },
    {
      route: { page: "due" },
      label: "Due",
      icon: "calendar",
      tone: overdue > 0 ? "overdue" : "due",
      count: counts?.due,
      note: overdue > 0 ? `${overdue} overdue` : undefined,
    },
    { route: { page: "waiting" }, label: "Waiting", icon: "hourglass", tone: "waiting", count: counts?.waiting },
    { route: { page: "done" }, label: "Done today", icon: "checkCircle", tone: "done", count: counts?.done_today },
  ];

  const active = contexts.filter((context) => !context.archived_at);
  const archived = contexts.filter((context) => context.archived_at);

  return (
    <>
      <header className="home-header">
        <p className="home-date">{formatFullDate(todayInKolkata())}</p>
        <h1>{greeting()}</h1>
      </header>

      <div className="home-capture">
        <CaptureForm placeholder="Capture a task to the inbox…" />
      </div>

      <div className="bento">
        <nav className="tiles" aria-label="Task lists">
          {tiles.map((tile, index) => (
            <a
              key={tile.label}
              href={href(tile.route)}
              className={`tile tile-${tile.tone} rise`}
              style={{ "--i": index } as CSSProperties}
            >
              <span className="tile-icon" {...shared(tile.route.page, "icon")}>
                <Icon name={tile.icon} size={20} />
              </span>
              <CountUp value={tile.count} />
              <span className="tile-label" {...shared(tile.route.page, "title")}>
                {tile.label}
              </span>
              {tile.note && <span className="tile-note">{tile.note}</span>}
            </a>
          ))}
        </nav>
        <StudyWidget />
      </div>

      <section className="home-section">
        <h2>Contexts</h2>
        <div className="folders">
          {active.map((context, index) => (
            <Folder
              key={context.id}
              context={context}
              projects={projects.filter((p) => p.context_id === context.id && !p.archived_at)}
              counts={counts}
              index={index}
            />
          ))}
          <div className="folder folder-new">
            <p className="hint">
              <Icon name="plus" size={16} />
              New context
            </p>
            <AddForm label="Context name" onAdd={(name) => write(() => createWorkContext(name))} />
          </div>
        </div>
        {archived.length > 0 && (
          <details className="archived-contexts">
            <summary>
              <Icon name="chevronRight" size={14} />
              Archived contexts ({archived.length})
            </summary>
            <div className="archived-links">
              {archived.map((context) => (
                <a key={context.id} className="chip project" href={href({ page: "context", id: context.id })}>
                  <Icon name="archive" size={12} />
                  {context.name}
                </a>
              ))}
            </div>
          </details>
        )}
      </section>
    </>
  );
}

/** A context as a folder: its open-task count, and its active projects with theirs. */
function Folder(props: { context: Context; projects: Project[]; counts: TaskCounts | null; index: number }) {
  const { context, projects, counts, index } = props;
  const open = counts?.contexts[context.id] ?? 0;
  return (
    <article className="folder rise" style={{ "--i": index + 4 } as CSSProperties}>
      <a className="folder-head" href={href({ page: "context", id: context.id })}>
        <span className="folder-icon" {...shared(`ctx-${context.id}`, "icon")}>
          <Icon name="layers" size={18} />
        </span>
        <span className="folder-name">
          <span {...shared(`ctx-${context.id}`, "title")}>{context.name}</span>
        </span>
        {open > 0 && <span className="count">{open}</span>}
      </a>
      {projects.length === 0 ? (
        <p className="hint">No active projects</p>
      ) : (
        <ul className="folder-projects">
          {projects.map((project) => {
            const projectOpen = counts?.projects[project.id] ?? 0;
            return (
              <li key={project.id}>
                <a href={href({ page: "project", id: project.id })}>
                  <span className="bullet" aria-hidden="true" {...shared(`prj-${project.id}`, "icon")} />
                  <span className="folder-project-name">
                    <span {...shared(`prj-${project.id}`, "title")}>{project.name}</span>
                  </span>
                  {projectOpen > 0 && <span className="folder-project-count">{projectOpen}</span>}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
