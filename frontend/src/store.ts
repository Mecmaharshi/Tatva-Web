// Shared state: contexts, projects, subjects and the open study session; a counter that
// reloads everything after a write; and error reporting. There is no client-side cache;
// after every write each view fetches again, so a 409 (stale version) is followed by fresh data.

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import {
  listTasks,
  type Context,
  type Project,
  type StudySession,
  type Subject,
  type Task,
  type TaskQuery,
} from "./api";

export type AppData = {
  contexts: Context[];
  projects: Project[];
  subjects: Subject[];
  /** The study session that is running or paused, if any (ADR 0008). */
  openSession: StudySession | null;
  /** Goes up after every write; views reload when it changes. */
  dataVersion: number;
  changed: () => void;
  report: (error: unknown) => void;
};

export const AppDataContext = createContext<AppData | null>(null);

export function useApp(): AppData {
  const data = useContext(AppDataContext);
  if (!data) throw new Error("useApp needs an AppDataContext provider.");
  return data;
}

/** Run a write, report a failure, then reload everything. Resolves to whether it succeeded. */
export function useWrite(): (write: () => Promise<unknown>) => Promise<boolean> {
  const { changed, report } = useApp();
  return useCallback(
    async (write) => {
      try {
        await write();
        return true;
      } catch (error) {
        report(error);
        return false;
      } finally {
        changed();
      }
    },
    [changed, report],
  );
}

/** The tasks for a query, reloaded after every write. Null while the first load runs. */
export function useTasks(query: TaskQuery): Task[] | null {
  const { dataVersion, report } = useApp();
  const key = JSON.stringify(query);
  const [loaded, setLoaded] = useState<{ key: string; tasks: Task[] } | null>(null);

  useEffect(() => {
    let current = true;
    listTasks(JSON.parse(key) as TaskQuery).then(
      (tasks) => current && setLoaded({ key, tasks }),
      (error: unknown) => current && report(error),
    );
    return () => {
      current = false;
    };
  }, [key, dataVersion, report]);

  return loaded?.key === key ? loaded.tasks : null;
}
