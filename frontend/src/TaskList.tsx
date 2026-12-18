// Task lists: rows, the inline editor, drag-to-reorder and quick capture (ADR 0006).
// Dragging uses the browser's built-in drag and drop, within one list at a time.

import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type FormEvent } from "react";

import {
  createTask,
  deleteTask,
  moveTask,
  STATUS_LABELS,
  updateTask,
  type Status,
  type Task,
  type TaskFields,
} from "./api";
import { dateInKolkata, formatDate, formatTime, todayInKolkata } from "./dates";
import { Icon } from "./icons";
import { href } from "./route";
import { useApp, useWrite } from "./store";

type ListProps = {
  tasks: Task[];
  /** Show each task's project, for views that mix projects. */
  showProject?: boolean;
  reorderable?: boolean;
  empty?: string;
};

export function TaskList({ tasks, showProject = false, reorderable = true, empty = "Nothing here." }: ListProps) {
  const write = useWrite();
  const [editing, setEditing] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  // Where the dragged task would land: before tasks[drop], or at the end when drop === tasks.length.
  const [drop, setDrop] = useState<number | null>(null);

  if (tasks.length === 0) return <p className="empty">{empty}</p>;

  function endDrag() {
    setDragged(null);
    setDrop(null);
  }

  function dropDragged(event: DragEvent) {
    event.preventDefault();
    const from = tasks.findIndex((task) => task.id === dragged);
    if (from === -1 || drop === null) return endDrag();
    const task = tasks[from];
    const rest = tasks.filter((other) => other.id !== task.id);
    const at = drop > from ? drop - 1 : drop;
    endDrag();
    if (at === from) return; // dropped where it was
    const after = rest[at - 1] ?? null;
    const before = rest[at] ?? null;
    void write(() => moveTask(task, after?.id ?? null, before?.id ?? null));
  }

  function dragOver(event: DragEvent<HTMLLIElement>, index: number) {
    if (dragged === null) return; // not a drag from this list
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const box = event.currentTarget.getBoundingClientRect();
    setDrop(event.clientY < box.top + box.height / 2 ? index : index + 1);
  }

  return (
    <ul className="task-list" onDrop={dropDragged}>
      {tasks.map((task, index) =>
        editing === task.id ? (
          <TaskEditor key={task.id} task={task} onClose={() => setEditing(null)} />
        ) : (
          <TaskRow
            key={task.id}
            task={task}
            index={index}
            showProject={showProject}
            onEdit={() => setEditing(task.id)}
            className={[
              dragged === task.id ? "dragging" : "",
              drop === index ? "drop-before" : drop === tasks.length && index === tasks.length - 1 ? "drop-after" : "",
            ].join(" ")}
            draggable={reorderable}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", task.title);
              setDragged(task.id);
            }}
            onDragOver={(event) => dragOver(event, index)}
            onDragEnd={endDrag}
          />
        ),
      )}
    </ul>
  );
}

type RowProps = {
  task: Task;
  /** Position in the list, for the staggered fade-in. */
  index: number;
  showProject: boolean;
  onEdit: () => void;
  className: string;
  draggable: boolean;
  onDragStart: (event: DragEvent<HTMLLIElement>) => void;
  onDragOver: (event: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
};

/** Ticking a task plays its moment (a pop, a burst, the strike-through) and saves 450 ms later, so
 * the moment is seen before the task leaves the list (ADR 0011). Leaving the page saves at once. */
function useCompletion(task: Task): [completing: boolean, complete: () => void] {
  const write = useWrite();
  const [completing, setCompleting] = useState(false);
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);

  function complete() {
    if (pending.current) return;
    setCompleting(true);
    const save = () => {
      pending.current = null;
      window.clearTimeout(timer);
      void write(() => updateTask(task, { status: "done" }));
    };
    const timer = window.setTimeout(save, 450);
    pending.current = save;
  }
  return [completing, complete];
}

function TaskRow({ task, index, showProject, onEdit, className, ...drag }: RowProps) {
  const { projects } = useApp();
  const write = useWrite();
  const [completing, complete] = useCompletion(task);
  const today = todayInKolkata();
  const done = task.status === "done";
  const project = projects.find((p) => p.id === task.project_id);
  const rowClass = done ? "is-done" : completing ? "is-completing" : "";

  return (
    <li className={`task ${rowClass} ${className}`} style={{ "--i": index } as CSSProperties} {...drag}>
      {drag.draggable && <span className="grip" aria-hidden="true" title="Drag to reorder" />}
      <input
        type="checkbox"
        checked={done || completing}
        aria-label={done ? `Reopen "${task.title}"` : `Mark "${task.title}" done`}
        onChange={() => (done ? void write(() => updateTask(task, { status: "todo" })) : complete())}
      />
      <button type="button" className="task-title" onClick={onEdit} title="Edit">
        {task.title}
      </button>
      <span className="task-meta">
        {task.status === "in_progress" && <span className="chip in-progress">In progress</span>}
        {task.status === "waiting" && (
          <span className="chip waiting">Waiting{task.waiting_on ? ` on ${task.waiting_on}` : ""}</span>
        )}
        {task.due_date && !done && (
          <span className={`chip ${task.due_date < today ? "overdue" : task.due_date === today ? "due-today" : ""}`}>
            <Icon name="calendar" size={12} />
            {task.due_date < today ? "Overdue · " : task.due_date === today ? "Today · " : ""}
            {formatDate(task.due_date)}
          </span>
        )}
        {done && task.completed_at && (
          <span className="chip done">
            <Icon name="check" size={12} />
            Done{" "}
            {dateInKolkata(task.completed_at) === today
              ? formatTime(task.completed_at)
              : formatDate(dateInKolkata(task.completed_at))}
          </span>
        )}
        {task.notes && (
          <span className="chip" title={task.notes}>
            <Icon name="note" size={12} />
            Notes
          </span>
        )}
        {showProject && (
          <a className="chip project" href={project ? href({ page: "project", id: project.id }) : href({ page: "inbox" })}>
            <Icon name={project ? "folder" : "inbox"} size={12} />
            {project ? project.name : "Inbox"}
          </a>
        )}
      </span>
    </li>
  );
}

function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const write = useWrite();
  const [draft, setDraft] = useState<TaskFields>({
    title: task.title,
    project_id: task.project_id,
    notes: task.notes,
    status: task.status,
    due_date: task.due_date,
    waiting_on: task.waiting_on,
  });
  const set = (changes: Partial<TaskFields>) => setDraft((current) => ({ ...current, ...changes }));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await write(() => updateTask(task, draft))) onClose();
  }

  async function remove() {
    if (window.confirm(`Delete "${task.title}"?`) && (await write(() => deleteTask(task)))) onClose();
  }

  return (
    <li className="task-editor">
      <form onSubmit={save}>
        <input
          className="title-input"
          aria-label="Title"
          required
          autoFocus
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
        <div className="editor-fields">
          <label>
            Status
            <select value={draft.status} onChange={(event) => set({ status: event.target.value as Status })}>
              {(Object.keys(STATUS_LABELS) as Status[]).map((status) => (
                <option key={status} value={status}>
                  {STATUS_LABELS[status]}
                </option>
              ))}
            </select>
          </label>
          {draft.status === "waiting" && (
            <label>
              Waiting on
              <input
                value={draft.waiting_on ?? ""}
                placeholder="Who or what"
                onChange={(event) => set({ waiting_on: event.target.value || null })}
              />
            </label>
          )}
          <label>
            Due
            <input
              type="date"
              value={draft.due_date ?? ""}
              onChange={(event) => set({ due_date: event.target.value || null })}
            />
          </label>
          <label>
            Project
            <ProjectSelect value={draft.project_id} onChange={(project_id) => set({ project_id })} />
          </label>
        </div>
        <textarea
          aria-label="Notes"
          placeholder="Notes"
          rows={3}
          value={draft.notes ?? ""}
          onChange={(event) => set({ notes: event.target.value || null })}
        />
        <div className="actions">
          <button type="submit" className="primary">
            <Icon name="check" size={16} />
            Save
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="danger push-right" onClick={() => void remove()}>
            <Icon name="trash" size={16} />
            Delete
          </button>
        </div>
      </form>
    </li>
  );
}

/** Inbox or an active project, grouped by context. A task's current archived project stays listed. */
export function ProjectSelect({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { contexts, projects } = useApp();
  const current = projects.find((p) => p.id === value);
  return (
    <select value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">Inbox (no project)</option>
      {contexts
        .filter((context) => !context.archived_at)
        .map((context) => {
          const options = projects.filter((p) => p.context_id === context.id && !p.archived_at);
          return options.length === 0 ? null : (
            <optgroup key={context.id} label={context.name}>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          );
        })}
      {current?.archived_at && <option value={current.id}>{current.name} (archived)</option>}
    </select>
  );
}

type CaptureProps = {
  projectId?: string | null;
  placeholder: string;
  autoFocus?: boolean;
  /** Called after a task is added, e.g. to close the capture sheet. */
  onAdded?: () => void;
};

/** Quick capture: a title is enough. Without a project the task lands in the inbox. */
export function CaptureForm({ projectId = null, placeholder, autoFocus = false, onAdded }: CaptureProps) {
  const write = useWrite();
  const [title, setTitle] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (trimmed && (await write(() => createTask({ title: trimmed, project_id: projectId })))) {
      setTitle("");
      onAdded?.();
    }
  }

  return (
    <form className="capture" onSubmit={submit}>
      <span className="capture-field">
        <Icon name="plus" size={18} />
        <input
          aria-label="New task"
          placeholder={placeholder}
          autoFocus={autoFocus}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </span>
      <button type="submit" className="primary" disabled={!title.trim()}>
        Add
      </button>
    </form>
  );
}
