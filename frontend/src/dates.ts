// Dates are shown in Asia/Kolkata. Due dates are calendar dates (yyyy-mm-dd) with no time.

const KOLKATA = "Asia/Kolkata";

const isoDayInKolkata = new Intl.DateTimeFormat("en-CA", { timeZone: KOLKATA }); // en-CA gives yyyy-mm-dd

/** Today's date in Asia/Kolkata, as yyyy-mm-dd. */
export function todayInKolkata(): string {
  return isoDayInKolkata.format(new Date());
}

/** The Asia/Kolkata date of a UTC timestamp, as yyyy-mm-dd. */
export function dateInKolkata(timestamp: string): string {
  return isoDayInKolkata.format(new Date(timestamp));
}

const dayFormat = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** A calendar date such as 2026-12-07, shown as "Mon, 7 Dec". */
export function formatDate(isoDate: string): string {
  return dayFormat.format(new Date(`${isoDate}T00:00:00Z`));
}

const timeFormat = new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: KOLKATA });

/** A UTC timestamp, shown as a time of day in Asia/Kolkata. */
export function formatTime(timestamp: string): string {
  return timeFormat.format(new Date(timestamp));
}

/** A UTC timestamp, shown as "Mon, 7 Dec, 09:30" in Asia/Kolkata. */
export function formatDateTime(timestamp: string): string {
  return `${formatDate(dateInKolkata(timestamp))}, ${formatTime(timestamp)}`;
}

/** A calendar date (yyyy-mm-dd) moved by a number of days. */
export function shiftDay(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const dayMonthFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const longDateFormat = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const monthFormat = new Intl.DateTimeFormat("en-IN", { month: "short", timeZone: "UTC" });

const utcDate = (isoDate: string) => new Date(`${isoDate}T00:00:00Z`);

/** A calendar date shown as "6 Dec". */
export const formatDayMonth = (isoDate: string) => dayMonthFormat.format(utcDate(isoDate));

/** A calendar date shown as "Sun, 6 Dec 2026". */
export const formatLongDate = (isoDate: string) => longDateFormat.format(utcDate(isoDate));

const fullDateFormat = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** A calendar date shown as "Friday, 18 December". */
export const formatFullDate = (isoDate: string) => fullDateFormat.format(utcDate(isoDate));

const hourFormat = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: KOLKATA });

/** The hour of day in Asia/Kolkata, 0–23. */
export const hourInKolkata = () => Number(hourFormat.format(new Date()));

/** A calendar date's month, shown as "Dec". */
export const formatMonth = (isoDate: string) => monthFormat.format(utcDate(isoDate));

/** Whole days from one calendar date to another. */
export const daysBetween = (from: string, to: string) =>
  Math.round((utcDate(to).getTime() - utcDate(from).getTime()) / 86_400_000);
