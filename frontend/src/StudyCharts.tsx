// The charts below the weekly report (ADR 0010): a 12-month heatmap and three weekly trends.

import { useEffect, useState } from "react";

import { getDayTotals, getWeekSummaries, type DayTotals, type WeekSummary } from "./api";
import { ChartFrame, ColumnChart, Heatmap, LineChart, OTHER_COLOR, SERIES_COLORS, type Series, type WeekPoint } from "./charts";
import { formatDate, formatDayMonth, shiftDay } from "./dates";
import { useApp } from "./store";
import { compact } from "./timer";

const RANGES = [12, 26, 52] as const;

export function StudyCharts() {
  return (
    <>
      <HeatmapSection />
      <TrendsSection />
    </>
  );
}

function HeatmapSection() {
  const { subjects, dataVersion, report } = useApp();
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [days, setDays] = useState<DayTotals | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let current = true;
    setLoading(true);
    getDayTotals(subjectId).then(
      (loaded) => {
        if (!current) return;
        setDays(loaded);
        setLoading(false);
      },
      report,
    );
    return () => {
      current = false;
    };
  }, [subjectId, dataVersion, report]);

  const studiedDays = days ? days.seconds.filter((seconds) => seconds > 0).length : 0;
  const total = days ? days.seconds.reduce((sum, seconds) => sum + seconds, 0) : 0;
  const weeks = days ? Array.from({ length: days.seconds.length / 7 }, (_, i) => i).reverse() : [];

  return (
    <section>
      <h2>Last 12 months</h2>
      <div className="filter-row">
        <label>
          Subject
          <select value={subjectId ?? ""} onChange={(event) => setSubjectId(event.target.value || null)}>
            <option value="">All subjects</option>
            {subjects.map((subject) => (
              <option key={subject.id} value={subject.id}>
                {subject.name}
                {subject.archived_at ? " (archived)" : ""}
              </option>
            ))}
          </select>
        </label>
        {days && (
          <span className="hint">
            Studied on {studiedDays} day{studiedDays === 1 ? "" : "s"}, {compact(total, "0")} in total
          </span>
        )}
      </div>
      {days && (
        <div className={loading ? "reloading" : ""}>
          <ChartFrame
            title="Study time per day"
            subtitle={
              // The ramp flips in dark mode (ADR 0010), so the direction is named per theme.
              <>
                <span className="light-only">darker is more</span>
                <span className="dark-only">lighter is more</span>
              </>
            }
            table={
              <table className="report">
                <thead>
                  <tr>
                    <th>Week of</th>
                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                      <th key={day}>{day}</th>
                    ))}
                    <th>Week</th>
                  </tr>
                </thead>
                <tbody>
                  {weeks.map((week) => {
                    const values = days.seconds.slice(week * 7, week * 7 + 7);
                    return (
                      <tr key={week}>
                        <th scope="row">{formatDate(shiftDay(days.first_day, week * 7))}</th>
                        {values.map((seconds, day) => (
                          <td key={day}>{compact(seconds)}</td>
                        ))}
                        <td>
                          <strong>{compact(values.reduce((sum, seconds) => sum + seconds, 0))}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            }
          >
            <Heatmap firstDay={days.first_day} today={days.today} seconds={days.seconds} />
          </ChartFrame>
        </div>
      )}
    </section>
  );
}

function WeeksTable({ points, series }: { points: WeekPoint[]; series: Series[] }) {
  return (
    <table className="report">
      <thead>
        <tr>
          <th>Week</th>
          {series.map((s) => (
            <th key={s.key}>{s.name}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {points
          .map((point, index) => (
            <tr key={point.title}>
              <th scope="row">{point.title}</th>
              {series.map((s) => (
                <td key={s.key}>{compact(s.values[index])}</td>
              ))}
            </tr>
          ))
          .reverse()}
      </tbody>
    </table>
  );
}

function TrendsSection() {
  const { subjects, dataVersion, report } = useApp();
  const [range, setRange] = useState<(typeof RANGES)[number]>(12);
  const [summaries, setSummaries] = useState<WeekSummary[] | null>(null);

  useEffect(() => {
    let current = true;
    getWeekSummaries().then((loaded) => current && setSummaries(loaded), report);
    return () => {
      current = false;
    };
  }, [dataVersion, report]);

  if (!summaries) return null;

  // Subject colours come from the whole 52 weeks, so switching the range never repaints a subject.
  const yearTotals = new Map<string, number>();
  for (const week of summaries) {
    for (const [id, seconds] of Object.entries(week.subject_seconds)) {
      yearTotals.set(id, (yearTotals.get(id) ?? 0) + seconds);
    }
  }
  const ranked = [...yearTotals.entries()].filter(([, seconds]) => seconds > 0).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, SERIES_COLORS.length).map(([id]) => id);
  const hasOther = ranked.length > top.length;
  const name = (id: string) => subjects.find((subject) => subject.id === id)?.name ?? "Unknown subject";

  const shown = summaries.slice(-range);
  const points: WeekPoint[] = shown.map((week) => ({
    label: formatDayMonth(week.week_start),
    title: `Week of ${formatDate(week.week_start)}`,
  }));
  const totals = shown.map((week) => week.total_seconds);
  const planSeries: Series[] = [
    { key: "planned", name: "Planned", color: SERIES_COLORS[0], values: shown.map((week) => week.planned_seconds) },
    {
      key: "studied",
      name: "Studied in countdowns",
      color: SERIES_COLORS[1],
      values: shown.map((week) => week.countdown_seconds),
    },
  ];
  const subjectSeries: Series[] = [
    ...top.map((id, rank) => ({
      key: id,
      name: name(id),
      color: SERIES_COLORS[rank],
      values: shown.map((week) => week.subject_seconds[id] ?? 0),
    })),
    ...(hasOther
      ? [
          {
            key: "other",
            name: "Other",
            color: OTHER_COLOR,
            values: shown.map(
              (week) => week.total_seconds - top.reduce((sum, id) => sum + (week.subject_seconds[id] ?? 0), 0),
            ),
          },
        ]
      : []),
  ];
  const noStudy = summaries.every((week) => week.total_seconds === 0);

  return (
    <section>
      <h2>Trends</h2>
      <div className="filter-row">
        <fieldset className="segmented">
          <legend className="visually-hidden">Range</legend>
          <div className="segmented-track">
            {RANGES.map((weeks) => (
              <label key={weeks} className={range === weeks ? "selected" : ""}>
                <input
                  type="radio"
                  name="trend-range"
                  checked={range === weeks}
                  onChange={() => setRange(weeks)}
                />
                {weeks} weeks
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      {noStudy ? (
        <p className="empty">No study sessions in the last 52 weeks.</p>
      ) : (
        <>
          <ChartFrame
            title="Total studied per week"
            table={
              <WeeksTable
                points={points}
                series={[{ key: "total", name: "Total studied", color: SERIES_COLORS[0], values: totals }]}
              />
            }
          >
            <ColumnChart points={points} values={totals} name="Total studied per week" />
          </ChartFrame>
          <ChartFrame
            title="Planned vs studied per week"
            subtitle="countdown sessions"
            table={<WeeksTable points={points} series={planSeries} />}
          >
            <LineChart points={points} series={planSeries} name="Planned vs studied per week" />
          </ChartFrame>
          <ChartFrame
            title="Time per subject per week"
            subtitle={hasOther ? "your top three subjects of the last 52 weeks, the rest as Other" : undefined}
            table={<WeeksTable points={points} series={subjectSeries} />}
          >
            <LineChart points={points} series={subjectSeries} name="Time per subject per week" />
          </ChartFrame>
        </>
      )}
    </section>
  );
}
