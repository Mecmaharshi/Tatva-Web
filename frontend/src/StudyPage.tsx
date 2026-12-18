// The study timer (ADR 0008): the Study page, Home's Study widget, and the timer in the dock (ADR 0011).

import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";

import {
  createSubject,
  deleteSession,
  listStudySessions,
  pauseSession,
  resumeSession,
  startSession,
  stopSession,
  trimSession,
  updateSession,
  updateSubject,
  type StudyMode,
  type StudySession,
  type Subject,
} from "./api";
import { AddForm, Loading, PageHeader } from "./controls";
import { formatDate, formatTime, shiftDay, todayInKolkata } from "./dates";
import { Icon } from "./icons";
import { href } from "./route";
import { useApp, useWrite } from "./store";
import { askToNotify, duration, studiedMs, timerText, unlockSound, useNow, useZeroAlert } from "./timer";

const PAGE_TITLE = "Personal web app";

function subjectName(subjects: Subject[], id: string): string {
  return subjects.find((subject) => subject.id === id)?.name ?? "Unknown subject";
}

/** In the dock: the open session's timer on every page, the tab title, and the zero alert. */
export function TimerChip() {
  const { openSession, subjects } = useApp();
  const now = useNow(openSession !== null);
  const name = openSession ? subjectName(subjects, openSession.subject_id) : "";
  useZeroAlert(openSession, name);

  const shown = openSession ? timerText(openSession, now) : null;
  const paused = openSession?.status === "paused";
  const title = shown ? `${paused ? "Paused" : shown.text} · ${name}` : PAGE_TITLE;
  useEffect(() => {
    document.title = title;
  }, [title]);

  if (!openSession || !shown) return null;
  return (
    <a
      className={`timer-chip ${shown.overtime ? "overtime" : ""} ${paused ? "paused" : ""}`}
      href={href({ page: "study" })}
    >
      <span className="pulse-dot" aria-hidden="true" />
      <span className="timer-chip-subject">{name}</span>
      <span className="timer-chip-time">{paused ? "Paused" : shown.text}</span>
    </a>
  );
}

export function StudyPage() {
  const { openSession } = useApp();
  return (
    <>
      <PageHeader icon="timer" title="Study">
        Time a session with a countdown or a stopwatch. Each one is recorded as it runs.
      </PageHeader>
      {openSession ? <OpenSession session={openSession} /> : <StartForm />}
      <DaySessions />
      <Subjects />
    </>
  );
}

type StartChoice = { subjectId: string; mode: StudyMode; minutes: number };
const LAST_START = "study-last-start"; // remembered for the next session

/** The last start, or a 45-minute countdown. */
function lastChoice(): StartChoice {
  return {
    subjectId: "",
    mode: "countdown",
    minutes: 45,
    ...(JSON.parse(localStorage.getItem(LAST_START) ?? "{}") as Partial<StartChoice>),
  };
}

/** Starts a session and remembers the choice. Start also unlocks the zero alert's sound. */
function useStart(): (choice: StartChoice) => void {
  const write = useWrite();
  return (choice) => {
    unlockSound();
    if (choice.mode === "countdown") askToNotify();
    localStorage.setItem(LAST_START, JSON.stringify(choice));
    void write(() =>
      startSession({
        subject_id: choice.subjectId,
        mode: choice.mode,
        planned_minutes: choice.mode === "countdown" ? choice.minutes : null,
      }),
    );
  };
}

function StartForm() {
  const { subjects } = useApp();
  const startSessionNow = useStart();
  const active = subjects.filter((subject) => !subject.archived_at);
  const [choice, setChoice] = useState<StartChoice>(lastChoice);
  const subjectId = active.some((s) => s.id === choice.subjectId) ? choice.subjectId : (active[0]?.id ?? "");

  if (active.length === 0) return <p className="empty">Add a subject below to start studying.</p>;

  function start(event: FormEvent) {
    event.preventDefault();
    startSessionNow({ ...choice, subjectId });
  }

  return (
    <form className="start-form" onSubmit={start}>
      <label>
        Subject
        <select value={subjectId} onChange={(event) => setChoice({ ...choice, subjectId: event.target.value })}>
          {active.map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="segmented">
        <legend>Timer</legend>
        <div className="segmented-track">
          {(["countdown", "stopwatch"] as const).map((mode) => (
            <label key={mode} className={choice.mode === mode ? "selected" : ""}>
              <input
                type="radio"
                name="mode"
                value={mode}
                checked={choice.mode === mode}
                onChange={() => setChoice({ ...choice, mode })}
              />
              <Icon name={mode === "countdown" ? "hourglass" : "timer"} size={16} />
              {mode === "countdown" ? "Countdown" : "Stopwatch"}
            </label>
          ))}
        </div>
      </fieldset>
      {choice.mode === "countdown" && (
        <label>
          Minutes
          <span className="minutes">
            <input
              type="number"
              min={1}
              max={1440}
              required
              value={choice.minutes}
              onChange={(event) => setChoice({ ...choice, minutes: Number(event.target.value) })}
            />
            {[25, 45, 60, 90].map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={`preset ${choice.minutes === minutes ? "selected" : ""}`}
                aria-pressed={choice.minutes === minutes}
                onClick={() => setChoice({ ...choice, minutes })}
              >
                {minutes}
              </button>
            ))}
          </span>
        </label>
      )}
      <button type="submit" className="primary start">
        <Icon name="play" size={16} />
        Start
      </button>
    </form>
  );
}

type RingState = "running" | "paused" | "overtime";

function ringState(session: StudySession, now: number): RingState {
  return session.status === "paused" ? "paused" : timerText(session, now).overtime ? "overtime" : "running";
}

function ringCaption(session: StudySession, now: number): string {
  const state = ringState(session, now);
  if (state !== "running") return state === "paused" ? "Paused" : "Overtime";
  return session.planned_seconds === null ? "Stopwatch" : "Left";
}

/** The session ring. It is a meter: the share of the countdown studied so far. A stopwatch has
 * no end, so its ring only turns. */
function Ring(props: { session: StudySession; now: number; small?: boolean; children: ReactNode }) {
  const { session, now, small = false, children } = props;
  const planned = session.planned_seconds;
  const fraction = planned === null ? null : Math.min(1, studiedMs(session, now) / 1000 / planned);
  return (
    <div className={small ? "ring small" : "ring"}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        {/* The fill's violet-to-magenta gradient; one ring shows per page, so the id is unique. */}
        <defs>
          <linearGradient id="ring-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="ring-stop-1" />
            <stop offset="1" className="ring-stop-2" />
          </linearGradient>
        </defs>
        <circle className="ring-track" cx="60" cy="60" r="54" />
        {fraction === null ? (
          <circle className="ring-spin" cx="60" cy="60" r="54" pathLength={100} />
        ) : (
          <circle
            className="ring-progress"
            cx="60"
            cy="60"
            r="54"
            pathLength={100}
            style={{ strokeDashoffset: 100 - fraction * 100 }}
          />
        )}
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}

/** Pause or Resume, then Stop. Resume also unlocks the zero alert's sound. */
function SessionControls({ session }: { session: StudySession }) {
  const write = useWrite();
  const paused = session.status === "paused";
  return (
    <>
      {paused ? (
        <button
          type="button"
          className="primary"
          onClick={() => {
            unlockSound();
            void write(() => resumeSession(session));
          }}
        >
          <Icon name="play" size={16} />
          Resume
        </button>
      ) : (
        <button type="button" onClick={() => void write(() => pauseSession(session))}>
          <Icon name="pause" size={16} />
          Pause
        </button>
      )}
      <button type="button" className={paused ? "" : "primary"} onClick={() => void write(() => stopSession(session))}>
        <Icon name="stop" size={16} />
        Stop
      </button>
    </>
  );
}

function OpenSession({ session }: { session: StudySession }) {
  const { subjects } = useApp();
  const write = useWrite();
  const now = useNow(true);
  const shown = timerText(session, now);
  const planned = session.planned_seconds;

  return (
    <section className={`open-session ${ringState(session, now)}`}>
      <Ring session={session} now={now}>
        <p className="session-subject">{subjectName(subjects, session.subject_id)}</p>
        <p className={`timer-display ${shown.text.length > 6 ? "long" : ""}`}>{shown.text}</p>
        <p className="ring-caption">{ringCaption(session, now)}</p>
      </Ring>
      <p className="hint">
        {planned === null ? "Stopwatch" : `Countdown, ${duration(planned)}`} · Started {formatTime(session.started_at)}
        {session.pause_count > 0 && ` · ${session.pause_count} pause${session.pause_count === 1 ? "" : "s"}`}
      </p>
      <div className="actions">
        <SessionControls session={session} />
        <button
          type="button"
          className="danger"
          onClick={() => {
            if (window.confirm("Discard this session? It won't count.")) void write(() => deleteSession(session));
          }}
        >
          <Icon name="trash" size={16} />
          Discard
        </button>
      </div>
      <NoteField key={session.version} session={session} />
    </section>
  );
}

/** Home's Study block (ADR 0011): the open session's ring and controls, or quick starts for
 * the subject used last. */
export function StudyWidget() {
  const { subjects, openSession, dataVersion, report } = useApp();
  const startSessionNow = useStart();
  const now = useNow(openSession !== null);
  const [today, setToday] = useState<StudySession[] | null>(null);
  const [choice, setChoice] = useState<StartChoice>(lastChoice);

  useEffect(() => {
    let current = true;
    listStudySessions(todayInKolkata()).then((loaded) => current && setToday(loaded), report);
    return () => {
      current = false;
    };
  }, [dataVersion, report]);

  const active = subjects.filter((subject) => !subject.archived_at);
  const subjectId = active.some((s) => s.id === choice.subjectId) ? choice.subjectId : (active[0]?.id ?? "");
  const studiedToday = (today ?? []).reduce((sum, session) => sum + studiedMs(session, now) / 1000, 0);
  const state = openSession ? ringState(openSession, now) : "idle";

  return (
    <section className={`widget study-widget ${state}`}>
      <div className="widget-head">
        <span className="widget-icon">
          <Icon name="timer" size={18} />
        </span>
        <h2>Study</h2>
        {today && <span className="badge">{duration(studiedToday)} today</span>}
        <a className="widget-link" href={href({ page: "study" })}>
          Open
          <Icon name="chevronRight" size={14} />
        </a>
      </div>
      {openSession ? (
        <div className="study-widget-body">
          <Ring session={openSession} now={now} small>
            <p className="timer-display">{timerText(openSession, now).text}</p>
          </Ring>
          <div className="study-widget-info">
            <p className="session-subject">{subjectName(subjects, openSession.subject_id)}</p>
            <p className="ring-caption">{ringCaption(openSession, now)}</p>
            <div className="actions">
              <SessionControls session={openSession} />
            </div>
          </div>
        </div>
      ) : active.length === 0 ? (
        <p className="hint">Add a subject on the Study page to start studying.</p>
      ) : (
        <div className="quick-start">
          <select
            aria-label="Subject"
            value={subjectId}
            onChange={(event) => setChoice({ ...choice, subjectId: event.target.value })}
          >
            {active.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
          <div className="quick-buttons">
            {[25, 45, 60].map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={minutes === 45 ? "primary" : ""}
                onClick={() => startSessionNow({ subjectId, mode: "countdown", minutes })}
              >
                <Icon name="play" size={14} />
                {minutes} min
              </button>
            ))}
            <button
              type="button"
              onClick={() => startSessionNow({ subjectId, mode: "stopwatch", minutes: choice.minutes })}
            >
              <Icon name="timer" size={15} />
              Stopwatch
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function NoteField({ session }: { session: StudySession }) {
  const write = useWrite();
  const [note, setNote] = useState(session.note ?? "");
  const changed = note !== (session.note ?? "");
  return (
    <form
      className="add-form note-form"
      onSubmit={(event) => {
        event.preventDefault();
        void write(() => updateSession(session, { note: note.trim() || null }));
      }}
    >
      <input aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      {changed && (
        <button type="submit" className="pop-in">
          Save note
        </button>
      )}
    </form>
  );
}

function DaySessions() {
  const { dataVersion, report, openSession } = useApp();
  const [day, setDay] = useState(todayInKolkata);
  const [sessions, setSessions] = useState<StudySession[] | null>(null);
  const now = useNow(openSession !== null);
  const today = todayInKolkata();

  useEffect(() => {
    let current = true;
    listStudySessions(day).then((loaded) => current && setSessions(loaded), report);
    return () => {
      current = false;
    };
  }, [day, dataVersion, report]);

  const total = (sessions ?? []).reduce((sum, session) => sum + studiedMs(session, now) / 1000, 0);

  return (
    <section>
      <div className="day-header">
        <h2>{day === today ? "Today" : formatDate(day)}</h2>
        {sessions && <span className="badge">Studied {duration(total)}</span>}
        <span className="day-nav">
          <button
            type="button"
            className="icon-button"
            aria-label="Previous day"
            onClick={() => setDay(shiftDay(day, -1))}
          >
            <Icon name="chevronLeft" size={16} />
          </button>
          <button type="button" disabled={day === today} onClick={() => setDay(today)}>
            Today
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Next day"
            disabled={day >= today}
            onClick={() => setDay(shiftDay(day, 1))}
          >
            <Icon name="chevronRight" size={16} />
          </button>
        </span>
      </div>
      {sessions === null ? (
        <Loading rows={2} />
      ) : sessions.length === 0 ? (
        <p className="empty">No sessions on this day.</p>
      ) : (
        <ul className="session-list">
          {sessions.map((session, index) => (
            <SessionRow key={session.id} session={session} index={index} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SessionRow({ session, index, now }: { session: StudySession; index: number; now: number }) {
  const { subjects } = useApp();
  const [editing, setEditing] = useState(false);
  const studied = studiedMs(session, now) / 1000;
  const over = session.planned_seconds !== null ? studied - session.planned_seconds : 0;

  return (
    <li className="session-row" style={{ "--i": index } as CSSProperties}>
      <div className="session-line">
        <span className="session-time">
          <Icon name="clock" size={14} />
          {formatTime(session.started_at)}–{session.ended_at ? formatTime(session.ended_at) : "now"}
        </span>
        <strong>{subjectName(subjects, session.subject_id)}</strong>
        <span className="session-studied">{duration(studied)}</span>
        <span className="hint">
          {session.planned_seconds === null ? "stopwatch" : `of ${duration(session.planned_seconds)} planned`}
        </span>
        {over >= 60 && <span className="chip overdue">+{duration(over)} over</span>}
        {session.pause_count > 0 && (
          <span className="chip">
            {session.pause_count} pause{session.pause_count === 1 ? "" : "s"}, {duration(session.paused_seconds)}
          </span>
        )}
        {session.status !== "finished" && <span className="chip due-today">{session.status}</span>}
        <button type="button" className="ghost row-action" onClick={() => setEditing(!editing)}>
          <Icon name={editing ? "x" : "pencil"} size={15} />
          {editing ? "Close" : "Edit"}
        </button>
      </div>
      {session.note && !editing && <p className="session-note">{session.note}</p>}
      {editing && <SessionEditor session={session} studiedSeconds={studied} onDone={() => setEditing(false)} />}
    </li>
  );
}

function SessionEditor(props: { session: StudySession; studiedSeconds: number; onDone: () => void }) {
  const { session, studiedSeconds, onDone } = props;
  const { subjects } = useApp();
  const write = useWrite();
  const [subjectId, setSubjectId] = useState(session.subject_id);
  const [note, setNote] = useState(session.note ?? "");
  const [minutes, setMinutes] = useState(Math.floor(studiedSeconds / 60));
  const choices = subjects.filter((subject) => !subject.archived_at || subject.id === session.subject_id);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (await write(() => updateSession(session, { subject_id: subjectId, note: note.trim() || null }))) onDone();
  }

  return (
    <div className="session-editor">
      <form className="editor-fields" onSubmit={save}>
        <label>
          Subject
          <select value={subjectId} onChange={(event) => setSubjectId(event.target.value)}>
            {choices.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          Note
          <input value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button type="submit" className="primary">
          <Icon name="check" size={16} />
          Save
        </button>
      </form>
      <div className="editor-fields">
        {session.status === "finished" && (
          <form
            className="trim-form"
            onSubmit={async (event) => {
              event.preventDefault();
              if (await write(() => trimSession(session, minutes))) onDone();
            }}
          >
            <label>
              Actually studied (minutes)
              <input
                type="number"
                min={0}
                max={Math.floor(studiedSeconds / 60)}
                value={minutes}
                onChange={(event) => setMinutes(Number(event.target.value))}
              />
            </label>
            <button type="submit">Trim</button>
          </form>
        )}
        <button
          type="button"
          className="danger push-right"
          onClick={async () => {
            if (window.confirm("Delete this session? It won't count.") && (await write(() => deleteSession(session)))) {
              onDone();
            }
          }}
        >
          <Icon name="trash" size={16} />
          Delete session
        </button>
      </div>
    </div>
  );
}

function Subjects() {
  const { subjects } = useApp();
  const write = useWrite();
  return (
    <section>
      <h2>Subjects</h2>
      {subjects.length === 0 && <p className="empty">No subjects yet.</p>}
      <ul className="subject-list">
        {subjects.map((subject, index) => (
          <li key={subject.id} className={subject.archived_at ? "is-archived" : ""} style={{ "--i": index } as CSSProperties}>
            <span className="avatar" aria-hidden="true">
              {subject.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="subject-name">{subject.name}</span>
            {subject.archived_at && <span className="chip">Archived</span>}
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const name = window.prompt("Rename subject", subject.name)?.trim();
                if (name && name !== subject.name) void write(() => updateSubject(subject, { name }));
              }}
            >
              <Icon name="pencil" size={15} />
              Rename
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => void write(() => updateSubject(subject, { archived: !subject.archived_at }))}
            >
              <Icon name={subject.archived_at ? "unarchive" : "archive"} size={15} />
              {subject.archived_at ? "Unarchive" : "Archive"}
            </button>
          </li>
        ))}
      </ul>
      <AddForm label="New subject" onAdd={(name) => write(() => createSubject(name))} />
    </section>
  );
}
