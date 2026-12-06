// Study timer helpers (ADR 0008): time arithmetic, display, and the alert when a countdown
// reaches zero (a beep, a desktop notification and the tab title).

import { useEffect, useState } from "react";

import type { StudySession } from "./api";

/** Milliseconds studied: start to end (or now), minus every pause, the current one included. */
export function studiedMs(session: StudySession, now: number): number {
  const end = session.ended_at ? Date.parse(session.ended_at) : now;
  const pausedNow = session.paused_at ? now - Date.parse(session.paused_at) : 0;
  return Math.max(0, end - Date.parse(session.started_at) - session.paused_seconds * 1000 - pausedNow);
}

/** Seconds as 4:05 or 1:04:05. */
export function clock(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Seconds as "45 min" or "1 h 05 min", rounded down to the minute. */
export function duration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h} h ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
}

/** What the timer shows: a countdown's time left, then its overtime; a stopwatch's time so far. */
export function timerText(session: StudySession, now: number): { text: string; overtime: boolean } {
  const studied = studiedMs(session, now) / 1000;
  if (session.planned_seconds === null) return { text: clock(studied), overtime: false };
  const left = session.planned_seconds - studied;
  return left > 0 ? { text: clock(Math.ceil(left)), overtime: false } : { text: `+${clock(-left)}`, overtime: true };
}

/** The current time, updated every second while `active`. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

// Sound: browsers allow audio only after the user has clicked on the page, so Start and
// Resume unlock it ahead of the alert.
let audio: AudioContext | null = null;

export function unlockSound(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

function beep(): void {
  audio ??= new AudioContext();
  const context = audio;
  void context.resume();
  for (let i = 0; i < 3; i++) {
    const start = context.currentTime + i * 0.35;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.0001, start);
    volume.gain.exponentialRampToValueAtTime(0.3, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.3);
  }
}

/** Ask once, when a countdown starts, whether the app may show desktop notifications. */
export function askToNotify(): void {
  if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission();
}

const ALERTED = "study-timer-alerted"; // the last session that has alerted, so a reload doesn't repeat it

/** Alert once when a running countdown reaches zero: a beep and, if allowed, a desktop notification. */
export function useZeroAlert(session: StudySession | null, subjectName: string): void {
  useEffect(() => {
    if (!session || session.status !== "running" || session.planned_seconds === null) return;
    if (localStorage.getItem(ALERTED) === session.id) return;
    const planned = session.planned_seconds;
    const alert = () => {
      localStorage.setItem(ALERTED, session.id);
      beep();
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(`${subjectName}: countdown finished`, {
          body: `${duration(planned)} planned. Overtime is counting until you stop.`,
        });
      }
    };
    // One timeout, not a polling interval: browsers throttle repeating timers in background tabs far more.
    const left = planned * 1000 - studiedMs(session, Date.now());
    if (left <= 0) return alert();
    const id = window.setTimeout(alert, left);
    return () => window.clearTimeout(id);
  }, [session, subjectName]);
}

/** Seconds as "45m" or "1h 05m", for tables and charts; `zero` for no time at all. */
export function compact(totalSeconds: number, zero = "–"): string {
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes === 0) return totalSeconds > 0 ? "<1m" : zero;
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}
