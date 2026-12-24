import { timePosition } from "../evidence.ts";
import { useState } from "react";
import { arc, pie, line, area, curveMonotoneX } from "d3-shape";
import { mean, median, rollups } from "d3-array";
import { labels } from "../evidence.ts";

export const tone = {
  QUARANTINE: "var(--coral)",
  WARNING_BANNER: "var(--gold)",
  SAFE_INBOX: "var(--jade)",
  UNKNOWN: "var(--slate)",
};
const band = (s) => (s === null ? "Unscored" : Math.min(4, Math.floor(s / 20)));
const decision = (e) => e.decision || "Unavailable";
export function matches(e, f) {
  if (!f) return true;
  switch (f.kind) {
    case "Flagged":
      return ["QUARANTINE", "WARNING_BANNER"].includes(e.outcome);
    case "Outcome":
      return e.outcome === f.value;
    case "Ranges":
      return band(e.score) === f.value;
    case "Findings":
      return e.findings.some((x) => x.category === f.value);
    case "Actions":
      return decision(e) === f.value;
    default:
      return true;
  }
}
function Outcomes({ scans, choose, filter }) {
  const data = Object.entries(labels).map(([value, label]) => ({
    kind: "Outcome",
    label,
    value,
    count: scans.filter((s) => s.evidence.outcome === value).length,
  }));
  const ring = arc().innerRadius(63).outerRadius(82).cornerRadius(4);
  const segments = pie()
    .sort(null)
    .value((d) => d.count)
    .padAngle(0.035)(data.filter((d) => d.count));
  const [hover, set] = useState(null);
  const focus = data.find((d) => d.value === (hover || filter?.value));
  return (
    <div className="sheet min-w-0">
      <h2>Scan outcomes</h2>
      <div className="outcomes">
        <svg viewBox="-90 -90 180 180" aria-hidden="true">
          {segments.map((d) => (
            <path
              key={d.data.value}
              d={ring(d)}
              fill={tone[d.data.value]}
              opacity={!focus || focus === d.data ? 1 : 0.35}
              onMouseEnter={() => set(d.data.value)}
              onMouseLeave={() => set(null)}
              onClick={() => choose(d.data)}
              className="cursor-pointer"
            />
          ))}
          <text
            textAnchor="middle"
            y="4"
            fill="currentColor"
            fontSize="32"
            fontWeight="600"
          >
            {focus
              ? Math.round((100 * focus.count) / scans.length) + "%"
              : scans.length}
          </text>
          <text
            textAnchor="middle"
            y="25"
            fill="var(--text-muted)"
            fontSize="12"
          >
            {focus?.label || "Messages"}
          </text>
        </svg>
        <div>
          {data.map((d) => (
            <button
              className="legend"
              key={d.value}
              onMouseEnter={() => set(d.value)}
              onMouseLeave={() => set(null)}
              disabled={!d.count}
              aria-pressed={filter?.value === d.value}
              onClick={() => choose(d)}
            >
              <i style={{ background: tone[d.value] }} />
              {d.label}
              <b>{d.count}</b>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
function Trend({ scans, inspect }) {
  const [windowSize, zoom] = useState(24);
  const [offset, pan] = useState(0);
  const eligible = scans
    .filter((s) => s.evidence.timestamp && s.evidence.score !== null)
    .sort((a, b) => b.evidence.timestamp.localeCompare(a.evidence.timestamp));
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((eligible.length - 1) / windowSize) * windowSize),
  );
  const points = eligible.slice(start, start + windowSize).reverse();
  const days = rollups(
    points,
    (items) => items,
    (s) => new Date(s.evidence.timestamp).toLocaleDateString(),
  );

  const [hover, set] = useState(null);
  const current = points.find((s) => s.key === hover) || points.at(-1);
  if (!current)
    return (
      <p className="text-muted py-8">
        A timestamp and trust score are needed to plot a message.
      </p>
    );
  const time = (s) => Date.parse(s.evidence.timestamp);
  const x = (s) =>
    20 + 560 * timePosition(time(s), time(points[0]), time(points.at(-1)));
  const y = (s) => 135 - 1.2 * s.evidence.score;
  const e = current.evidence;
  return (
    <div>
      {eligible.length > 6 && (
        <div className="flex flex-wrap items-center gap-2">
          <label>
            Timeline{" "}
            <select
              className="control"
              aria-label="Timeline window"
              value={windowSize}
              onChange={(e) => {
                zoom(Number(e.target.value));
                pan(0);
              }}
            >
              {[6, 12, 24, 48, 250].map((n) => (
                <option key={n} value={n}>
                  {n === 250 ? "All" : n + " scans"}
                </option>
              ))}
            </select>
          </label>
          <button
            className="control disabled:opacity-50"
            disabled={start + windowSize >= eligible.length}
            onClick={() => pan(start + windowSize)}
          >
            ← Older
          </button>
          <button
            className="control disabled:opacity-50"
            disabled={!start}
            onClick={() => pan(Math.max(0, start - windowSize))}
          >
            Newer →
          </button>
        </div>
      )}
      <div className="trend">
        <svg
          viewBox="0 0 600 150"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="fadeScore" x2="0" y2="1">
              <stop stopColor="var(--jade)" stopOpacity=".24" />
              <stop offset="1" stopColor="var(--jade)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[15, 75, 135].map((v) => (
            <path
              key={v}
              d={"M0 " + v + "h600"}
              stroke="var(--border-line2)"
              strokeDasharray="4 5"
            />
          ))}
          <path
            d={area().x(x).y0(135).y1(y).curve(curveMonotoneX)(points)}
            fill="url(#fadeScore)"
          />
          <path
            d={line().x(x).y(y).curve(curveMonotoneX)(points)}
            stroke="var(--jade)"
            pathLength="1"
            strokeWidth="2.5"
            fill="none"
          />
        </svg>
        {[100, 50, 0].map((n) => (
          <small key={n} style={{ top: 90 - 0.8 * n + "%" }}>
            {n}
          </small>
        ))}
        {points.map((s, i) => (
          <button
            key={s.key}
            className="dot"
            aria-label={
              "Inspect score " +
              s.evidence.score +
              " for " +
              (s.evidence.subject || s.evidence.sender)
            }
            data-current={current === s}
            style={{
              left: x(s, i) / 6 + "%",
              top: y(s) / 1.5 + "%",
              color: tone[s.evidence.outcome],
            }}
            onFocus={() => set(s.key)}
            onMouseEnter={() => set(s.key)}
            onClick={() => inspect(s)}
          />
        ))}
      </div>
      <button className="point-info" onClick={() => inspect(current)}>
        <strong style={{ color: tone[e.outcome] }}>{e.score}/100</strong>
        <bdi className="truncate">{e.subject || e.sender || "Untitled"}</bdi>
        <span>
          {new Date(e.timestamp).toLocaleString(undefined, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}{" "}
          ↗
        </span>
      </button>
      <p className="caption">
        Scans {start + 1}–{start + points.length} of {eligible.length} scored
        messages by recency · oldest first · elapsed time
      </p>
      <details className="audit-note">
        <summary>Inspect individual timestamps</summary>
        {days.map(([day, items]) => (
          <section key={day}>
            <h4>
              {day} · {items.length} scans · Mean trust{" "}
              {mean(items, (s) => s.evidence.score).toFixed(1)}
            </h4>
            {items.map((s) => (
              <button
                className="block control text-left"
                key={s.key}
                onClick={() => inspect(s)}
              >
                {s.evidence.timestamp} · {s.evidence.score}/100 ·{" "}
                {s.evidence.subject}
              </button>
            ))}
          </section>
        ))}
      </details>
    </div>
  );
}
function Bars({ mode, scans, filter, choose }) {
  const items = scans.map((s) => s.evidence);
  const [measure, setMeasure] = useState("Messages");
  const average = mode !== "Ranges" && measure === "Mean trust";
  const groups = items.flatMap((e) => {
    const keys =
      mode === "Findings"
        ? [...new Set(e.findings.map((f) => f.category))]
        : [mode === "Actions" ? decision(e) : band(e.score)];
    return keys.map((key) => ({ key, score: e.score }));
  });
  const counts = new Map(
    rollups(
      groups,
      (v) => ({ count: v.length, avg: mean(v, (x) => x.score) }),
      (v) => v.key,
    ),
  );
  const keys =
    mode === "Ranges"
      ? [0, 1, 2, 3, 4, ...(counts.has("Unscored") ? ["Unscored"] : [])]
      : [...counts.keys()].sort(
          (a, b) => counts.get(b).count - counts.get(a).count,
        );
  return (
    <>
      {mode !== "Ranges" && (
        <div className="flex gap-4 mt-3 text-sm">
          {["Messages", "Mean trust"].map((m) => (
            <button
              key={m}
              className={
                m === measure
                  ? "text-mint underline underline-offset-4"
                  : "text-muted"
              }
              aria-pressed={m === measure}
              onClick={() => setMeasure(m)}
            >
              {m}
            </button>
          ))}
        </div>
      )}
      <div className="bar-list">
        {!keys.length && <p>No findings supplied.</p>}
        {keys.map((value) => {
          const label =
            typeof value === "number"
              ? ["0 – <20", "20 – <40", "40 – <60", "60 – <80", "80 – 100"][
                  value
                ]
              : value || "Uncategorized";
          const { count = 0, avg } = counts.get(value) || {};
          return (
            <button
              key={value}
              className="analysis-bar"
              disabled={!count}
              aria-pressed={filter?.kind === mode && filter.value === value}
              onClick={() => choose({ kind: mode, label, value })}
            >
              <bdi>{label}</bdi>
              <span>
                <i
                  style={{
                    width:
                      (average ? (avg ?? 0) : (100 * count) / scans.length) +
                      "%",
                  }}
                />
              </span>
              <b>{average ? (avg?.toFixed(1) ?? "—") : count}</b>
            </button>
          );
        })}
      </div>
      <p className="caption">
        {average
          ? "Mean trust out of 100 · excludes unscored messages"
          : mode === "Findings"
            ? "Messages per finding · categories may overlap"
            : mode === "Ranges"
              ? "Messages per trust score range"
              : "Messages per reported decision"}{" "}
        · select a bar to filter
      </p>
    </>
  );
}
export function Analytics({ scans, filter, change, inspect }) {
  const [mode, set] = useState("Trend");
  const values = scans.map((s) => s.evidence.score).filter((n) => n !== null);
  function choose(next) {
    change(
      filter?.kind === next.kind && filter.value === next.value ? null : next,
    );
  }
  return (
    <>
      <div className="metrics">
        {[
          ["Messages", scans.length],
          ["Average trust", mean(values)?.toFixed(1) ?? "—"],
          ["Median trust", median(values) ?? "—"],
          ["Unscored", scans.length - values.length],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="charts">
        <Outcomes scans={scans} choose={choose} filter={filter} />
        <section className="sheet min-w-0">
          <div className="flex flex-wrap justify-between gap-2 items-center">
            <h2>
              {mode === "Trend"
                ? "Trust over time"
                : mode === "Ranges"
                  ? "Score distribution"
                  : mode === "Findings"
                    ? "Top findings"
                    : "Action decisions"}
            </h2>
            <div className="switches">
              {["Trend", "Ranges", "Findings", "Actions"].map((m) => (
                <button
                  key={m}
                  aria-pressed={m === mode}
                  onClick={() => set(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          {mode === "Trend" ? (
            <Trend scans={scans} inspect={inspect} />
          ) : (
            <Bars mode={mode} scans={scans} filter={filter} choose={choose} />
          )}
        </section>
      </div>
    </>
  );
}
