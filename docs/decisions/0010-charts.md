# 0010. Charts: hand-written SVG, a study heatmap and three weekly trends

Status: Accepted, 2026-12-07. Lands with M5. Changed 2026-12-07: the charts have dark-mode colours, since the app gained a dark mode (ADR 0011). Changed 2026-12-18: the charts took the app's violet colour family ("Midnight Iridescent", ADR 0011): violet, magenta and gold series and a violet heatmap, all validated again in both modes against the glass chart surfaces.

## Context

The reports' last two items are a heatmap and trends, left for last as charts (ADR 0009). ADR 0003 makes any chart library its own dependency decision, and every dependency can read vault secrets once the vault exists. The page's strict CSP allows no inline scripts or styles. There are only two chart shapes: a grid of days, and a value per week.

## Decision

- **No chart library.** The charts are SVG written in React components (`frontend/src/charts.tsx`): a calendar heatmap, a column chart and a line chart.
- **Heatmap.** One cell per day for 53 Sunday-to-Saturday weeks ending with this week, so the last 12 months. A subject picker filters it. Colour is magnitude, in one hue (violet), light to dark in six fixed bins: none, under 30 min, 30–60 min, 1–2 h, 2–3 h, and 3 h or more. Fixed bins mean the same colour means the same time in every month. A scale legend names the bins.
- **Trends**, one chart each, over the last 12, 26 or 52 weeks:
  - total studied per week, as columns;
  - planned vs studied per week, as two lines on one axis, with the same definitions as the weekly report (ADR 0009);
  - time per subject per week, as one line per subject. The three subjects with the most time in the last 52 weeks get their own lines and colours; the rest are summed into a grey "Other". The colours come from the 52-week ranking, not the range shown, so switching the range never repaints a subject.
- **Data.** `GET /api/reports/days` (the heatmap, optionally one subject) and `GET /api/reports/weeks` (52 weeks; the page slices the range). Both are computed on request, like the weekly report.
- **Readability.** Series colours come from the dataviz reference palette's hues, chosen to match the app: violet `#6a4ce2`, magenta `#ee7fac` and gold `#f2a600`, in that order. Of the 56 three-hue sets from the palette's eight, ten pass every check in both modes with all pairs compared; this is the one closest to the app's colours (worst colour-blind ΔE 17.0 light, 14.6 dark). Violet and teal-aqua were tried first and rejected: aqua and magenta collapse for red-green colour blindness. The heatmap uses a one-hue violet ramp: steps 200, 400, 500, 700 and 900 in light (monotone, every gap at least 0.06 in lightness; its lightest step recedes toward white, which the dataviz rule allows for a sequential heatmap). There is one y-axis per chart, in hours, with hairline gridlines. Every chart has a hover tooltip, the same details by keyboard (focus the chart, then use the arrow keys), a legend when it has two or more series, and a table view with every value.
- **Dark mode** (ADR 0011) uses the palette's own dark steps, not an inversion. The series are violet `#9887ef`, magenta `#e24d8b` and gold `#d28e05`, validated (all pairs) against the dark chart surface `#11131d` (nearly solid glass), each clearing 3:1 on it. "Other" is grey `#7a7a7a`. The heatmap's ramp flips, so little time sits near the dark surface and a lot is light: none, then violet steps 800, 600, 400, 300 and 100 (validated as a monotone ramp, its darkest step at 2.06:1 on the surface). The hovered column is one ramp step from slot 1: `#5b21b6` in light, `#c4b5fd` in dark. Grid, axis and text take the palette's dark chart inks. All chart colours are CSS custom properties, so a theme switch repaints them without re-rendering.

## Consequences

- No new dependency, and nothing in the page that the CSP would block.
- The chart code is ours to maintain: about three components and their axis maths.
- Magenta and gold sit below 3:1 contrast on white. The palette's relief rule applies: the legend, the end labels and the table views carry the values.
