// Reports (ADR 0009): one Sunday-to-Saturday week of study as two tables, then the charts (ADR 0010).

import { useEffect, useState, type CSSProperties } from "react";

import { getWeekReport, type WeekReport, type WeekTotals } from "./api";
import { Loading, PageHeader } from "./controls";
import { formatDate, shiftDay, todayInKolkata } from "./dates";
import { Icon } from "./icons";
import { StudyCharts } from "./StudyCharts";
import { useApp } from "./store";
import { compact } from "./timer";

/** Studied minus planned, with a sign: "+10m", "−25m" or "on plan". */
function difference(totals: WeekTotals): string {
  const diff = Math.floor(totals.countdown_seconds / 60) - Math.floor(totals.planned_seconds / 60);
  if (diff === 0) return "on plan";
  return `${diff > 0 ? "+" : "−"}${compact(Math.abs(diff) * 60)}`;
}

function percent(totals: WeekTotals): string {
  return totals.planned_seconds ? `${Math.round((totals.countdown_seconds / totals.planned_seconds) * 100)}%` : "–";
}

/** One of the week's figures: a label, the value and a note (the dataviz stat tile). */
function Stat({ label, value, note, index }: { label: string; value: string; note: string; index: number }) {
  return (
    <div className="stat rise" style={{ "--i": index } as CSSProperties}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

export function ReportsPage() {
  const { dataVersion, report } = useApp();
  const [day, setDay] = useState<string | undefined>(undefined); // undefined: this week
  const [week, setWeek] = useState<WeekReport | null>(null);
  const today = todayInKolkata();

  useEffect(() => {
    let current = true;
    getWeekReport(day).then((loaded) => current && setWeek(loaded), report);
    return () => {
      current = false;
    };
  }, [day, dataVersion, report]);

  const header = (
    <PageHeader icon="chart" title="Reports">
      Your study time by week, and how it compares with what you planned.
    </PageHeader>
  );
  if (!week) {
    return (
      <>
        {header}
        <Loading rows={4} />
      </>
    );
  }
  const isThisWeek = week.days.includes(today);
  const rows = [...week.subjects.map((subject) => ({ ...subject, key: subject.subject_id })), null];
  const { totals } = week;

  return (
    <>
      {header}
      <div className="day-header">
        <h2>
          {formatDate(week.days[0])} – {formatDate(week.days[6])}
        </h2>
        {isThisWeek && <span className="badge">This week</span>}
        <span className="day-nav">
          <button
            type="button"
            className="icon-button"
            aria-label="Previous week"
            onClick={() => setDay(shiftDay(week.week_start, -7))}
          >
            <Icon name="chevronLeft" size={16} />
          </button>
          <button type="button" disabled={isThisWeek} onClick={() => setDay(undefined)}>
            This week
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Next week"
            disabled={isThisWeek}
            onClick={() => setDay(shiftDay(week.week_start, 7))}
          >
            <Icon name="chevronRight" size={16} />
          </button>
        </span>
      </div>

      {totals.sessions === 0 ? (
        <p className="empty">No study sessions this week.</p>
      ) : (
        <>
          <div className="stat-row" key={week.week_start}>
            <Stat
              index={0}
              label="Studied"
              value={compact(totals.total_seconds, "0m")}
              note={`${totals.sessions} session${totals.sessions === 1 ? "" : "s"}`}
            />
            <Stat index={1} label="Planned" value={compact(totals.planned_seconds, "0m")} note="countdown lengths" />
            <Stat
              index={2}
              label="Studied in countdowns"
              value={compact(totals.countdown_seconds, "0m")}
              note={totals.planned_seconds ? `${percent(totals)} of plan` : "no countdowns"}
            />
            <Stat index={3} label="Stopwatch" value={compact(totals.stopwatch_seconds, "0m")} note="not planned" />
          </div>

          <h3>Planned vs actual</h3>
          <p className="hint">
            Planned is the countdown lengths you set; it is compared with the time you studied in those countdowns,
            overtime included and pauses left out. Stopwatch time has its own column.
          </p>
          <div className="table-card">
            <table className="report">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Planned</th>
                  <th>Studied</th>
                  <th>Difference</th>
                  <th>Of plan</th>
                  <th>Stopwatch</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const totals = row ?? week.totals;
                  const below = totals.countdown_seconds < totals.planned_seconds;
                  return (
                    <tr key={row?.key ?? "total"} className={row ? "" : "total-row"}>
                      <th scope="row">
                        {row ? row.name : "Total"}
                        {row?.archived && <span className="chip">Archived</span>}
                      </th>
                      <td>{compact(totals.planned_seconds)}</td>
                      <td>{compact(totals.countdown_seconds)}</td>
                      <td className={totals.planned_seconds ? (below ? "under" : "met") : ""}>
                        {totals.planned_seconds ? difference(totals) : "–"}
                      </td>
                      <td>{percent(totals)}</td>
                      <td>{compact(totals.stopwatch_seconds)}</td>
                      <td>
                        <strong>{compact(totals.total_seconds)}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h3>Daily totals</h3>
          <div className="table-card">
            <table className="report">
              <thead>
                <tr>
                  <th>Subject</th>
                  {week.days.map((date) => (
                    <th key={date} className={date === today ? "today" : ""}>
                      {formatDate(date).split(",")[0]}
                      <span className="hint"> {Number(date.slice(8))}</span>
                    </th>
                  ))}
                  <th>Week</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const totals = row ?? week.totals;
                  return (
                    <tr key={row?.key ?? "total"} className={row ? "" : "total-row"}>
                      <th scope="row">{row ? row.name : "Total"}</th>
                      {totals.daily_seconds.map((seconds, index) => (
                        <td key={week.days[index]} className={week.days[index] === today ? "today" : ""}>
                          {compact(seconds)}
                        </td>
                      ))}
                      <td>
                        <strong>{compact(totals.total_seconds)}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <StudyCharts />
    </>
  );
}
