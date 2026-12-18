// Calls to the backend's JSON API. There is no login (ADR 0004); the server refuses
// requests from other origins, and the browser sends this page's Origin on every write.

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
  body?: unknown; // sent as JSON
  raw?: Blob; // sent as is, for file uploads
};

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.raw !== undefined) headers["Content-Type"] = "application/octet-stream";

  const response = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    credentials: "same-origin",
    body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
  if (!response.ok) throw new ApiError(response.status, await errorMessage(response));
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && "detail" in data) {
      if (typeof data.detail === "string") return data.detail;
      // FastAPI's validation errors: a list of { loc, msg }.
      if (Array.isArray(data.detail) && typeof data.detail[0]?.msg === "string") {
        const field = data.detail[0].loc?.at(-1);
        return typeof field === "string" ? `${field}: ${data.detail[0].msg}` : data.detail[0].msg;
      }
    }
  } catch {
    // Not JSON: fall through to a generic message.
  }
  return `Request failed (${response.status}).`;
}

export const getHealth = () => apiFetch<{ status: string }>("/api/health");

// Work items (ADR 0006). Every record carries the version it was read at; a write
// sends it back, and the server refuses a stale one with 409.

type Synced = { id: string; version: number; created_at: string; updated_at: string };

export type Context = Synced & { name: string; archived_at: string | null };

export type Project = Synced & {
  context_id: string;
  name: string;
  notes: string | null;
  archived_at: string | null;
};

export type Status = "todo" | "in_progress" | "waiting" | "done";

export const STATUS_LABELS: Record<Status, string> = {
  todo: "To do",
  in_progress: "In progress",
  waiting: "Waiting",
  done: "Done",
};

export type TaskFields = {
  title: string;
  project_id: string | null;
  notes: string | null;
  status: Status;
  due_date: string | null; // yyyy-mm-dd, a calendar date in Asia/Kolkata
  waiting_on: string | null;
};

export type Task = Synced & TaskFields & { completed_at: string | null };

export type View = "inbox" | "due" | "waiting" | "done_today";
export type TaskQuery = { view: View } | { project_id: string } | { context_id: string };

const json = (method: string, body: unknown) => ({ method, body });

export const listContexts = () => apiFetch<Context[]>("/api/contexts");

export const createContext = (name: string) => apiFetch<Context>("/api/contexts", json("POST", { name }));

export const updateContext = (context: Context, changes: { name?: string; archived?: boolean }) =>
  apiFetch<Context>(
    `/api/contexts/${context.id}`,
    json("PUT", {
      version: context.version,
      name: changes.name ?? context.name,
      archived: changes.archived ?? context.archived_at !== null,
    }),
  );

export const listProjects = () => apiFetch<Project[]>("/api/projects");

export const createProject = (contextId: string, name: string) =>
  apiFetch<Project>("/api/projects", json("POST", { context_id: contextId, name }));

export const updateProject = (
  project: Project,
  changes: { context_id?: string; name?: string; notes?: string | null; archived?: boolean },
) =>
  apiFetch<Project>(
    `/api/projects/${project.id}`,
    json("PUT", {
      version: project.version,
      context_id: changes.context_id ?? project.context_id,
      name: changes.name ?? project.name,
      notes: changes.notes !== undefined ? changes.notes : project.notes,
      archived: changes.archived ?? project.archived_at !== null,
    }),
  );

export const listTasks = (query: TaskQuery) =>
  apiFetch<Task[]>(`/api/tasks?${new URLSearchParams(query as Record<string, string>)}`);

export const createTask = (fields: Partial<TaskFields> & { title: string }) =>
  apiFetch<Task>("/api/tasks", json("POST", fields));

export const updateTask = (task: Task, changes: Partial<TaskFields>) => {
  const fields: TaskFields = {
    title: task.title,
    project_id: task.project_id,
    notes: task.notes,
    status: task.status,
    due_date: task.due_date,
    waiting_on: task.waiting_on,
    ...changes,
  };
  return apiFetch<Task>(`/api/tasks/${task.id}`, json("PUT", { ...fields, version: task.version }));
};

/** Reorder: the task now sits right after `afterId` and right before `beforeId` (either may be null). */
export const moveTask = (task: Task, afterId: string | null, beforeId: string | null) =>
  apiFetch<Task>(
    `/api/tasks/${task.id}/move`,
    json("POST", { version: task.version, after_id: afterId, before_id: beforeId }),
  );

export const deleteTask = (task: Task) =>
  apiFetch<void>(`/api/tasks/${task.id}?version=${task.version}`, { method: "DELETE" });

/** What Home shows (ADR 0011): each view's size, and open tasks per project and per context. */
export type TaskCounts = {
  inbox: number;
  due: number;
  overdue: number;
  waiting: number;
  done_today: number;
  projects: Record<string, number>;
  contexts: Record<string, number>;
};

export const getTaskCounts = () => apiFetch<TaskCounts>("/api/tasks/counts");

// Backups (ADR 0007).

export type BackupAccount = {
  id: string;
  email: string;
  created_at: string;
  last_ok_at: string | null;
  last_error: string | null;
};

export type BackupRun = {
  id: string;
  account_email: string;
  trigger: "scheduled" | "manual";
  status: "ok" | "failed";
  started_at: string;
  finished_at: string;
  file_name: string | null;
  size_bytes: number | null;
  error: string | null;
};

export type BackupStatus = {
  key_exists: boolean;
  google_configured: boolean;
  accounts: BackupAccount[];
  runs: BackupRun[];
  running: boolean;
};

export type BackupFile = { id: string; name: string; size: number | null; created_at: string };

export type RestoreResult = { tested: boolean; counts: Record<string, number>; safety_copy: string | null };

export const getBackupStatus = () => apiFetch<BackupStatus>("/api/backups");

export const createBackupKey = () => apiFetch<{ key: string }>("/api/backups/key", { method: "POST" });

export const showBackupKey = () => apiFetch<{ key: string }>("/api/backups/key");

export const importBackupKey = (key: string) => apiFetch<void>("/api/backups/key/import", json("POST", { key }));

export const backUpNow = () => apiFetch<BackupRun[]>("/api/backups/run", { method: "POST" });

export const connectGoogleAccount = () => apiFetch<{ auth_url: string }>("/api/backups/connect", { method: "POST" });

export const disconnectGoogleAccount = (account: BackupAccount) =>
  apiFetch<void>(`/api/backups/accounts/${account.id}`, { method: "DELETE" });

export const listBackupFiles = (account: BackupAccount) =>
  apiFetch<BackupFile[]>(`/api/backups/accounts/${account.id}/files`);

export const restoreFromDrive = (account: BackupAccount, file: BackupFile, test: boolean) =>
  apiFetch<RestoreResult>("/api/backups/restore", json("POST", { account_id: account.id, file_id: file.id, test }));

export const restoreFromFile = (file: File, test: boolean) =>
  apiFetch<RestoreResult>(`/api/backups/restore-file?test=${test}`, { method: "POST", raw: file });

// Study timer (ADR 0008).

export type Subject = Synced & { name: string; archived_at: string | null };

export type StudyMode = "countdown" | "stopwatch";

export type StudySession = Synced & {
  subject_id: string;
  mode: StudyMode;
  planned_seconds: number | null;
  started_at: string;
  paused_at: string | null;
  paused_seconds: number;
  pause_count: number;
  ended_at: string | null;
  note: string | null;
  status: "running" | "paused" | "finished";
  actual_seconds: number; // as of the response
};

export const listSubjects = () => apiFetch<Subject[]>("/api/subjects");

export const createSubject = (name: string) => apiFetch<Subject>("/api/subjects", json("POST", { name }));

export const updateSubject = (subject: Subject, changes: { name?: string; archived?: boolean }) =>
  apiFetch<Subject>(
    `/api/subjects/${subject.id}`,
    json("PUT", {
      version: subject.version,
      name: changes.name ?? subject.name,
      archived: changes.archived ?? subject.archived_at !== null,
    }),
  );

export const getOpenSession = () => apiFetch<StudySession | null>("/api/study/current");

/** The sessions that started on one Asia/Kolkata day (yyyy-mm-dd), newest first. */
export const listStudySessions = (day: string) => apiFetch<StudySession[]>(`/api/study/sessions?day=${day}`);

export const startSession = (fields: {
  subject_id: string;
  mode: StudyMode;
  planned_minutes: number | null;
  note?: string | null;
}) => apiFetch<StudySession>("/api/study/sessions", json("POST", fields));

const sessionAction = (action: "pause" | "resume" | "stop") => (session: StudySession) =>
  apiFetch<StudySession>(`/api/study/sessions/${session.id}/${action}`, json("POST", { version: session.version }));

export const pauseSession = sessionAction("pause");
export const resumeSession = sessionAction("resume");
export const stopSession = sessionAction("stop");

export const updateSession = (session: StudySession, changes: { subject_id?: string; note?: string | null }) =>
  apiFetch<StudySession>(
    `/api/study/sessions/${session.id}`,
    json("PUT", {
      version: session.version,
      subject_id: changes.subject_id ?? session.subject_id,
      note: changes.note !== undefined ? changes.note : session.note,
    }),
  );

/** Cut a finished session's actual time shorter. */
export const trimSession = (session: StudySession, actualMinutes: number) =>
  apiFetch<StudySession>(
    `/api/study/sessions/${session.id}/trim`,
    json("POST", { version: session.version, actual_minutes: actualMinutes }),
  );

export const deleteSession = (session: StudySession) =>
  apiFetch<void>(`/api/study/sessions/${session.id}?version=${session.version}`, { method: "DELETE" });

// Reports (ADR 0009).

export type WeekTotals = {
  daily_seconds: number[]; // Sunday first
  planned_seconds: number; // countdown lengths
  countdown_seconds: number; // time studied in those countdowns, overtime included
  stopwatch_seconds: number;
  total_seconds: number;
  sessions: number;
};

export type SubjectWeek = WeekTotals & { subject_id: string; name: string; archived: boolean };

export type WeekReport = { week_start: string; days: string[]; subjects: SubjectWeek[]; totals: WeekTotals };

/** The Sunday-to-Saturday week containing `day` (yyyy-mm-dd), or this week. */
export const getWeekReport = (day?: string) =>
  apiFetch<WeekReport>(day ? `/api/reports/week?start=${day}` : "/api/reports/week");

// Chart data (ADR 0010).

/** Seconds studied per day for the heatmap: 53 weeks from first_day (a Sunday) to the end of this week. */
export type DayTotals = { first_day: string; today: string; seconds: number[] };

export type WeekSummary = WeekTotals & { week_start: string; subject_seconds: Record<string, number> };

export const getDayTotals = (subjectId: string | null) =>
  apiFetch<DayTotals>(subjectId ? `/api/reports/days?subject_id=${subjectId}` : "/api/reports/days");

/** The last 52 Sunday-to-Saturday weeks, oldest first; the page slices the range it shows. */
export const getWeekSummaries = () => apiFetch<WeekSummary[]>("/api/reports/weeks?weeks=52");
