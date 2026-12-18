// The views and pages of M1 (ADR 0006): Inbox, Due, Waiting, Done today, and a page per
// context and per project. Each opens from Home and has a back button to the level above (ADR 0011).

import type { CSSProperties } from "react";

import { createProject, STATUS_LABELS, updateContext, updateProject, type Status, type Task } from "./api";
import { AddForm, EditableTitle, Loading, NotesEditor, PageHeader, shared, type Back } from "./controls";
import { Icon } from "./icons";
import { href } from "./route";
import { useApp, useTasks, useWrite } from "./store";
import { CaptureForm, TaskList } from "./TaskList";

const HOME: Back = { href: href({ page: "home" }), label: "Home" };

/** A section heading with a count badge. */
const CountHeading = ({ title, count }: { title: string; count: number }) => (
  <>
    {title}
    <span className="count">{count}</span>
  </>
);

export function InboxPage() {
  const tasks = useTasks({ view: "inbox" });
  return (
    <>
      <PageHeader icon="inbox" title="Inbox" back={HOME} vt="inbox">
        Tasks not filed into a project yet. Open one to file it.
      </PageHeader>
      {tasks ? <TaskList tasks={tasks} empty="The inbox is empty." /> : <Loading />}
    </>
  );
}

export function DuePage() {
  const { contexts, projects } = useApp();
  const tasks = useTasks({ view: "due" });
  const header = (
    <PageHeader icon="calendar" title="Due" back={HOME} vt="due">
      Open tasks that are overdue or due today, by context.
    </PageHeader>
  );
  if (!tasks) {
    return (
      <>
        {header}
        <Loading />
      </>
    );
  }

  const contextOf = (task: Task) => projects.find((p) => p.id === task.project_id)?.context_id ?? null;
  const groups = [
    { key: "inbox", title: "Inbox", tasks: tasks.filter((task) => task.project_id === null) },
    ...contexts.map((context) => ({
      key: context.id,
      title: context.name,
      tasks: tasks.filter((task) => task.project_id !== null && contextOf(task) === context.id),
    })),
  ].filter((group) => group.tasks.length > 0);

  return (
    <>
      {header}
      {groups.length === 0 && <p className="empty">Nothing is due today.</p>}
      {groups.map((group) => (
        <section key={group.key}>
          <h2>
            <CountHeading title={group.title} count={group.tasks.length} />
          </h2>
          <TaskList tasks={group.tasks} showProject />
        </section>
      ))}
    </>
  );
}

export function WaitingPage() {
  const tasks = useTasks({ view: "waiting" });
  return (
    <>
      <PageHeader icon="hourglass" title="Waiting" back={HOME} vt="waiting">
        Tasks blocked on someone or something else.
      </PageHeader>
      {tasks ? <TaskList tasks={tasks} showProject empty="Nothing is waiting." /> : <Loading />}
    </>
  );
}

export function DoneTodayPage() {
  const tasks = useTasks({ view: "done_today" });
  return (
    <>
      <PageHeader icon="checkCircle" title="Done today" back={HOME} vt="done">
        Completed since midnight, newest first. Untick one to reopen it.
      </PageHeader>
      {tasks ? (
        <TaskList tasks={tasks} showProject reorderable={false} empty="Nothing done yet today." />
      ) : (
        <Loading />
      )}
    </>
  );
}

/** Tasks in one list per status, in the order given. A done list starts collapsed. */
function StatusGroups({ tasks, statuses, showProject }: { tasks: Task[]; statuses: Status[]; showProject: boolean }) {
  if (statuses.every((status) => !tasks.some((task) => task.status === status))) {
    return <p className="empty">No tasks yet.</p>;
  }
  return (
    <>
      {statuses.map((status) => {
        const group = tasks.filter((task) => task.status === status);
        if (group.length === 0) return null;
        const list = <TaskList tasks={group} showProject={showProject} />;
        const heading = <CountHeading title={STATUS_LABELS[status]} count={group.length} />;
        return status === "done" ? (
          <details key={status} className="status-group">
            <summary>
              <Icon name="chevronRight" size={14} />
              {heading}
            </summary>
            {list}
          </details>
        ) : (
          <section key={status} className="status-group">
            <h3>{heading}</h3>
            {list}
          </section>
        );
      })}
    </>
  );
}

function ProjectCards({ projects }: { projects: { id: string; name: string }[] }) {
  if (projects.length === 0) return null;
  return (
    <ul className="project-grid">
      {projects.map((p, index) => (
        <li key={p.id} className="rise" style={{ "--i": index } as CSSProperties}>
          <a className="project-card" href={href({ page: "project", id: p.id })}>
            <span className="project-card-icon" {...shared(`prj-${p.id}`, "icon")}>
              <Icon name="folder" size={18} />
            </span>
            <span className="project-card-name">
              <span {...shared(`prj-${p.id}`, "title")}>{p.name}</span>
            </span>
            <Icon name="arrowRight" size={16} />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ContextPage({ id }: { id: string }) {
  const { contexts, projects } = useApp();
  const write = useWrite();
  const tasks = useTasks({ context_id: id });
  const context = contexts.find((c) => c.id === id);
  if (!context) return contexts.length === 0 ? <Loading /> : <p className="empty">This context does not exist.</p>;

  const own = projects.filter((p) => p.context_id === id);
  const active = own.filter((p) => !p.archived_at);
  const archived = own.filter((p) => p.archived_at);

  return (
    <>
      <EditableTitle
        icon="layers"
        back={HOME}
        vt={`ctx-${context.id}`}
        name={context.name}
        onRename={(name) => write(() => updateContext(context, { name }))}
      />
      <div className="page-actions">
        {context.archived_at ? (
          <>
            <span className="chip">Archived</span>
            <button type="button" onClick={() => void write(() => updateContext(context, { archived: false }))}>
              <Icon name="unarchive" size={16} />
              Unarchive
            </button>
          </>
        ) : (
          <button type="button" onClick={() => void write(() => updateContext(context, { archived: true }))}>
            <Icon name="archive" size={16} />
            Archive context
          </button>
        )}
      </div>

      <h2>
        <CountHeading title="Projects" count={active.length} />
      </h2>
      {active.length === 0 && <p className="empty">No active projects.</p>}
      <ProjectCards projects={active} />
      {!context.archived_at && (
        <AddForm label="New project" onAdd={(name) => write(() => createProject(context.id, name))} />
      )}
      {archived.length > 0 && (
        <details className="status-group">
          <summary>
            <Icon name="chevronRight" size={14} />
            <CountHeading title="Archived projects" count={archived.length} />
          </summary>
          <ProjectCards projects={archived} />
        </details>
      )}

      <h2>Open tasks</h2>
      {tasks ? <StatusGroups tasks={tasks} statuses={["in_progress", "todo", "waiting"]} showProject /> : <Loading />}
    </>
  );
}

export function ProjectPage({ id }: { id: string }) {
  const { contexts, projects } = useApp();
  const write = useWrite();
  const tasks = useTasks({ project_id: id });
  const project = projects.find((p) => p.id === id);
  if (!project) return projects.length === 0 ? <Loading /> : <p className="empty">This project does not exist.</p>;
  const context = contexts.find((c) => c.id === project.context_id);

  return (
    <>
      <EditableTitle
        icon="folder"
        vt={`prj-${project.id}`}
        back={context ? { href: href({ page: "context", id: context.id }), label: context.name } : HOME}
        name={project.name}
        onRename={(name) => write(() => updateProject(project, { name }))}
      />
      <div className="page-actions">
        <label>
          Context
          <select
            value={project.context_id}
            onChange={(event) => void write(() => updateProject(project, { context_id: event.target.value }))}
          >
            {contexts
              .filter((c) => !c.archived_at || c.id === project.context_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        {project.archived_at ? (
          <>
            <span className="chip">Archived</span>
            <button type="button" onClick={() => void write(() => updateProject(project, { archived: false }))}>
              <Icon name="unarchive" size={16} />
              Unarchive
            </button>
          </>
        ) : (
          <button type="button" onClick={() => void write(() => updateProject(project, { archived: true }))}>
            <Icon name="archive" size={16} />
            Archive project
          </button>
        )}
      </div>
      <NotesEditor
        key={project.version}
        notes={project.notes}
        onSave={(notes) => write(() => updateProject(project, { notes }))}
      />

      {!project.archived_at && <CaptureForm projectId={project.id} placeholder={`Add a task to ${project.name}…`} />}
      {tasks ? (
        <StatusGroups tasks={tasks} statuses={["in_progress", "todo", "waiting", "done"]} showProject={false} />
      ) : (
        <Loading />
      )}
    </>
  );
}
