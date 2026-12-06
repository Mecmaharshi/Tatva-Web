// Hand-written SVG charts (ADR 0010): a calendar heatmap, a column chart and a line chart.
// Specs from the dataviz method: one hue light-to-dark for magnitude, categorical slots in a
// fixed validated order, 2px lines, columns at most 24px wide with 4px rounded tops, hairline
// grid, one y-axis, a tooltip on hover and keyboard focus, and a table view for every chart.

import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

import { daysBetween, formatLongDate, formatMonth, shiftDay } from "./dates";
import { Icon } from "./icons";
import { compact } from "./timer";

// Colours are CSS custom properties, so each theme sets its own validated steps (styles.css,
// ADR 0010): light and dark are chosen separately, never inverted. They are applied through
// `style`, which takes var(); SVG presentation attributes may not.

/** Categorical slots 1-3 of the dataviz reference palette, validated (all pairs) in both modes. */
export const SERIES_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)"] as const;
export const OTHER_COLOR = "var(--series-other)"; // de-emphasis grey, for "Other"

const SURFACE = "var(--chart-surface)";
const GRID = "var(--chart-grid)";
const BASELINE = "var(--chart-baseline)";
const CROSSHAIR = "var(--chart-ink-2)";
const ACTIVE_COLUMN = "var(--series-1-active)"; // one ramp step from slot 1: the hovered column

/** Heatmap bins: fixed thresholds, so a colour means the same time in every month (ADR 0010).
 * Light mode runs light to dark; dark mode flips the ramp, so little time sits near the surface. */
export const HEAT_BINS = [
  { below: 1, color: "var(--heat-0)", label: "None" },
  { below: 30 * 60, color: "var(--heat-1)", label: "Under 30m" },
  { below: 60 * 60, color: "var(--heat-2)", label: "30m–1h" },
  { below: 2 * 3600, color: "var(--heat-3)", label: "1–2h" },
  { below: 3 * 3600, color: "var(--heat-4)", label: "2–3h" },
  { below: Infinity, color: "var(--heat-5)", label: "3h or more" },
];

const heatColor = (seconds: number) => HEAT_BINS.find((bin) => seconds < bin.below)!.color;

/** Clean y-axis ticks in hours, up to about four steps. */
function hourTicks(maxSeconds: number): { ticks: number[]; top: number } {
  const maxHours = maxSeconds / 3600;
  const step = [0.25, 0.5, 1, 2, 3, 5, 10, 20, 50, 100].find((s) => maxHours / s <= 4) ?? 200;
  const count = Math.max(1, Math.ceil(maxHours / step));
  return { ticks: Array.from({ length: count + 1 }, (_, i) => i * step * 3600), top: count * step * 3600 };
}

/** An axis tick: whole hours as "10h", anything else as "1h 30m" or "30m". */
const tickLabel = (seconds: number) => (seconds > 0 && seconds % 3600 === 0 ? `${seconds / 3600}h` : compact(seconds, "0"));

/** A column with 4px rounded top corners and a square foot on the baseline. */
function columnPath(x: number, top: number, width: number, base: number): string {
  const r = Math.min(4, width / 2, base - top);
  return `M${x},${base}V${top + r}A${r},${r} 0 0 1 ${x + r},${top}H${x + width - r}A${r},${r} 0 0 1 ${x + width},${top + r}V${base}Z`;
}

/** Arrow keys move the highlighted item, the same details a pointer shows. */
function arrowKeys(
  event: KeyboardEvent,
  active: number | null,
  last: number,
  steps: Partial<Record<string, number>>,
  set: (index: number) => void,
) {
  const step = steps[event.key];
  if (step === undefined) return;
  event.preventDefault();
  set(Math.min(last, Math.max(0, (active ?? last) + step)));
}

function Tooltip(props: { x: number; y: number; width: number; height: number; children: ReactNode }) {
  const { x, y, width, height, children } = props;
  return (
    <div
      className={`chart-tooltip ${x > width * 0.75 ? "to-left" : ""}`}
      role="status"
      style={{ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` }}
    >
      {children}
    </div>
  );
}

/** A titled chart with a Chart / Table switch: the table view carries every value. */
export function ChartFrame(props: { title: string; subtitle?: ReactNode; table: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <span>
          <strong>{props.title}</strong>
          {props.subtitle && <span className="hint"> · {props.subtitle}</span>}
        </span>
        <button type="button" className="ghost" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          <Icon name={asTable ? "chart" : "table"} size={15} />
          {asTable ? "Show chart" : "Show table"}
        </button>
      </figcaption>
      {asTable ? <div className="chart-table">{props.table}</div> : props.children}
    </figure>
  );
}

// Heatmap

const CELL = 11;
const PITCH = 13; // cell plus the 2px surface gap
const HEAT_LEFT = 30;
const HEAT_TOP = 18;

/** One cell per day, a column per Sunday-to-Saturday week, ending today. */
export function Heatmap({ firstDay, today, seconds }: { firstDay: string; today: string; seconds: number[] }) {
  const [active, setActive] = useState<number | null>(null);
  const last = Math.min(daysBetween(firstDay, today), seconds.length - 1);
  const weeks = Math.ceil(seconds.length / 7);
  const width = HEAT_LEFT + weeks * PITCH;
  const height = HEAT_TOP + 7 * PITCH;
  const position = (index: number) => ({
    x: HEAT_LEFT + Math.floor(index / 7) * PITCH,
    y: HEAT_TOP + (index % 7) * PITCH,
  });

  const months: { column: number; label: string }[] = [];
  for (let column = 0; column < weeks; column++) {
    const sunday = shiftDay(firstDay, column * 7);
    const newMonth = column === 0 || formatMonth(sunday) !== formatMonth(shiftDay(sunday, -7));
    if (newMonth && (months.length === 0 || column - months[months.length - 1].column >= 3)) {
      months.push({ column, label: formatMonth(sunday) });
    }
  }

  return (
    <div className="chart-plot heatmap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Study time per day for the last 12 months. Use the arrow keys to read each day."
        tabIndex={0}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(last)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) =>
          arrowKeys(event, active, last, { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }, setActive)
        }
      >
        {months.map(({ column, label }) => (
          <text key={column} x={HEAT_LEFT + column * PITCH} y={10} className="tick">
            {label}
          </text>
        ))}
        {[
          [1, "Mon"],
          [3, "Wed"],
          [5, "Fri"],
        ].map(([row, label]) => (
          <text key={label} x={0} y={HEAT_TOP + Number(row) * PITCH + CELL - 2} className="tick">
            {label}
          </text>
        ))}
        {seconds.slice(0, last + 1).map((value, index) => {
          const { x, y } = position(index);
          return (
            <g key={index} onPointerMove={() => setActive(index)}>
              <rect x={x - 1} y={y - 1} width={PITCH} height={PITCH} fill="transparent" />
              <rect
                className="cell"
                style={
                  {
                    "--c": Math.floor(index / 7),
                    fill: heatColor(value),
                    stroke: active === index ? "var(--chart-ink)" : "none",
                  } as CSSProperties
                }
                x={x}
                y={y}
                width={CELL}
                height={CELL}
                rx={2}
                strokeWidth={1.5}
              />
            </g>
          );
        })}
      </svg>
      {active !== null && (
        <Tooltip {...position(active)} width={width} height={height}>
          <strong>{compact(seconds[active], "No study")}</strong>
          <span>{formatLongDate(shiftDay(firstDay, active))}</span>
        </Tooltip>
      )}
      <div className="scale-legend" aria-label="Colour scale">
        {HEAT_BINS.map((bin) => (
          <span key={bin.label}>
            <i className="swatch" style={{ background: bin.color }} />
            {bin.label}
          </span>
        ))}
      </div>
    </div>
  );
}

// Weekly charts

const WIDE = 720;
const TALL = 230;
const LEFT = 48;
const TOP = 22;
const BOTTOM = 26;

export type WeekPoint = { label: string; title: string };

function YAxis({ ticks, y, right }: { ticks: number[]; y: (seconds: number) => number; right: number }) {
  return (
    <>
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={LEFT}
            x2={right}
            y1={y(tick)}
            y2={y(tick)}
            style={{ stroke: tick === 0 ? BASELINE : GRID }}
            strokeWidth={1}
          />
          <text x={LEFT - 6} y={y(tick)} dy="0.32em" textAnchor="end" className="tick">
            {tickLabel(tick)}
          </text>
        </g>
      ))}
    </>
  );
}

/** Which x labels to show: about six, always including the latest. */
const showLabel = (index: number, count: number) => (count - 1 - index) % Math.ceil(count / 6) === 0;

/** One series as columns: the title names it, so there is no legend. */
export function ColumnChart({ points, values, name }: { points: WeekPoint[]; values: number[]; name: string }) {
  const [active, setActive] = useState<number | null>(null);
  const right = WIDE - 16;
  const plotHeight = TALL - TOP - BOTTOM;
  const { ticks, top } = hourTicks(Math.max(0, ...values));
  const y = (seconds: number) => TOP + plotHeight - (seconds / top) * plotHeight;
  const band = (right - LEFT) / values.length;
  const barWidth = Math.min(24, band * 0.6);
  const x = (index: number) => LEFT + band * index + band / 2;
  const last = values.length - 1;
  const highest = values.reduce((best, value, index) => (value > values[best] ? index : best), 0);
  const labelled = new Set([last, highest].filter((index) => values[index] > 0));

  return (
    <div className="chart-plot">
      <svg
        viewBox={`0 0 ${WIDE} ${TALL}`}
        role="img"
        aria-label={`${name}. Use the arrow keys to read each week.`}
        tabIndex={0}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(last)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => arrowKeys(event, active, last, { ArrowLeft: -1, ArrowRight: 1 }, setActive)}
      >
        <YAxis ticks={ticks} y={y} right={right} />
        {values.map((value, index) => (
          <g key={index} onPointerMove={() => setActive(index)}>
            <rect x={LEFT + band * index} y={TOP} width={band} height={plotHeight} fill="transparent" />
            {value > 0 && (
              <path
                className="column"
                style={{ "--i": index, fill: active === index ? ACTIVE_COLUMN : SERIES_COLORS[0] } as CSSProperties}
                d={columnPath(x(index) - barWidth / 2, y(value), barWidth, y(0))}
              />
            )}
            {labelled.has(index) && (
              <text x={x(index)} y={y(value) - 6} textAnchor="middle" className="value">
                {compact(value)}
              </text>
            )}
            {showLabel(index, values.length) && (
              <text x={x(index)} y={TALL - 8} textAnchor="middle" className="tick">
                {points[index].label}
              </text>
            )}
          </g>
        ))}
      </svg>
      {active !== null && (
        <Tooltip x={x(active)} y={y(values[active])} width={WIDE} height={TALL}>
          <strong>{compact(values[active], "0")}</strong>
          <span>{points[active].title}</span>
        </Tooltip>
      )}
    </div>
  );
}

export type Series = { key: string; name: string; color: string; values: number[] };

/** Several series as lines on one axis, with a legend, end labels when they don't collide,
 * and a crosshair whose tooltip lists every series. */
export function LineChart({ points, series, name }: { points: WeekPoint[]; series: Series[]; name: string }) {
  const [active, setActive] = useState<number | null>(null);
  const plotHeight = TALL - TOP - BOTTOM;
  const count = points.length;
  const last = count - 1;
  const { ticks, top } = hourTicks(Math.max(0, ...series.flatMap((s) => s.values)));
  const y = (seconds: number) => TOP + plotHeight - (seconds / top) * plotHeight;

  // End labels only when they don't collide; otherwise the legend and the tooltip name the lines.
  const ends = series.map((s) => y(s.values[last] ?? 0)).sort((a, b) => a - b);
  const endLabels = ends.every((value, i) => i === 0 || value - ends[i - 1] >= 14);
  const right = endLabels ? WIDE - 120 : WIDE - 16;
  const x = (index: number) => (count === 1 ? (LEFT + right) / 2 : LEFT + ((right - LEFT) * index) / (count - 1));

  function pointerMove(event: PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const fraction = (event.clientX - box.left) / box.width;
    setActive(Math.min(last, Math.max(0, Math.round(fraction * last))));
  }

  return (
    <>
      <ul className="chart-legend">
        {series.map((s) => (
          <li key={s.key}>
            <i className="line-key" style={{ background: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
      <div className="chart-plot">
        <svg
          viewBox={`0 0 ${WIDE} ${TALL}`}
          role="img"
          aria-label={`${name}. Use the arrow keys to read each week.`}
          tabIndex={0}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(last)}
          onBlur={() => setActive(null)}
          onKeyDown={(event) => arrowKeys(event, active, last, { ArrowLeft: -1, ArrowRight: 1 }, setActive)}
        >
          <YAxis ticks={ticks} y={y} right={right} />
          {points.map(
            (point, index) =>
              showLabel(index, count) && (
                <text key={point.title} x={x(index)} y={TALL - 8} textAnchor="middle" className="tick">
                  {point.label}
                </text>
              ),
          )}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={TOP}
              y2={TOP + plotHeight}
              style={{ stroke: CROSSHAIR }}
              strokeWidth={1}
            />
          )}
          {series.map((s) => (
            <g key={s.key}>
              <path
                className="line"
                pathLength={1}
                d={s.values.map((value, index) => `${index ? "L" : "M"}${x(index)},${y(value)}`).join("")}
                fill="none"
                style={{ stroke: s.color }}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {[last, ...(active !== null && active !== last ? [active] : [])].map((index) => (
                <circle
                  className="dot"
                  key={index}
                  cx={x(index)}
                  cy={y(s.values[index])}
                  r={4}
                  style={{ fill: s.color, stroke: SURFACE }}
                  strokeWidth={2}
                />
              ))}
              {endLabels && (
                <text x={right + 10} y={y(s.values[last])} dy="0.32em" className="value">
                  {s.name} {compact(s.values[last], "0")}
                </text>
              )}
            </g>
          ))}
          <rect
            x={LEFT}
            y={TOP}
            width={right - LEFT}
            height={plotHeight}
            fill="transparent"
            onPointerMove={pointerMove}
          />
        </svg>
        {active !== null && (
          <Tooltip x={x(active)} y={TOP} width={WIDE} height={TALL}>
            <span>{points[active].title}</span>
            {series.map((s) => (
              <span key={s.key} className="tooltip-row">
                <i className="line-key" style={{ background: s.color }} />
                <strong>{compact(s.values[active], "0")}</strong> {s.name}
              </span>
            ))}
          </Tooltip>
        )}
      </div>
    </>
  );
}
