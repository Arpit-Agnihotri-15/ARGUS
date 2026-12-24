import { useState } from "react";
import { analysis } from "../evidence.ts";
const views = [
  "Authentication",
  "Membranes",
  "Coverage",
  "Sender risk",
  "Actions by risk",
  "Providers",
  "Score changes",
  "Risk by hour",
  "Investigation history",
];
function groups(e, view) {
  switch (view) {
    case "Authentication":
      return ["spf", "dkim", "dmarc"].map(
        (k) => k.toUpperCase() + " · " + (e[k] || "Unavailable"),
      );
    case "Membranes":
      return analysis(e)
        .filter((g) => g.indexes.length)
        .map((g) => g.id + " · " + g.name);
    case "Coverage":
      return [
        e.scanCoverage.mode || "Coverage unspecified",
        ...e.scanCoverage.unavailable.map((x) => "Missing · " + x),
        ...e.skippedChecks.map((x) => "Skipped · " + x),
      ];
    case "Sender risk":
      return [e.sender || "Unknown sender"];
    case "Actions by risk":
      return e.actions.length
        ? e.actions.map((a) => a.label || a.id)
        : [e.action || "No action supplied"];
    case "Providers":
      return [e.mailProvider || e.provider || "Unspecified"];
    case "Score changes":
      return e.findings
        .filter((f) => f.delta !== null)
        .map((f) => f.category + " · " + f.delta + " pts");
    case "Risk by hour":
      return e.timestamp
        ? [
            new Date(e.timestamp).toLocaleString(undefined, {
              weekday: "short",
              hour: "2-digit",
              hour12: false,
            }),
          ]
        : [];
    default:
      return [];
  }
}
function Matrix({ view, scans, data }) {
  const heat = view === "Risk by hour";
  const auth = view === "Authentication";
  const columns = heat
    ? ["00–05", "06–11", "12–17", "18–23"]
    : auth
      ? ["Pass", "Fail", "Other", "Missing"]
      : ["Low", "Warning", "Quarantine", "Unknown"];
  let rows;
  if (heat) {
    rows = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => [
      day,
      columns.map((_, j) => {
        const entries = scans.filter(({ evidence: e }) => {
          if (!e.timestamp) return false;
          const d = new Date(e.timestamp);
          return d.getDay() === i && Math.floor(d.getHours() / 6) === j;
        });
        const count = entries.filter(({ evidence: e }) =>
          ["QUARANTINE", "WARNING_BANNER"].includes(e.outcome),
        ).length;
        return [count, entries.length];
      }),
    ]);
  } else if (auth) {
    rows = ["spf", "dkim", "dmarc"].map((key) => [
      key.toUpperCase(),
      columns.map((_, i) => [
        scans.filter(({ evidence: e }) => {
          const value = e[key].toLowerCase();
          return (
            (value === "pass"
              ? 0
              : value === "fail"
                ? 1
                : !value || ["unavailable", "unknown"].includes(value)
                  ? 3
                  : 2) === i
          );
        }).length,
        scans.length,
      ]),
    ]);
  } else {
    rows = [...data].map(([label, items]) => [
      label,
      ["SAFE_INBOX", "WARNING_BANNER", "QUARANTINE", "UNKNOWN"].map((kind) => [
        items.filter((s) => s.evidence.outcome === kind).length,
        items.length,
      ]),
    ]);
  }
  if (!rows.length) return null;
  return (
    <div
      className="matrix-scroll"
      role="region"
      aria-label={view + " comparison"}
      tabIndex={0}
    >
      <table
        className={heat || auth ? "audit-matrix" : "audit-matrix outcome-table"}
      >
        <caption>
          {heat
            ? "Flagged / dated scans by local time · six-hour windows"
            : auth
              ? "Message results · Other includes softfail and neutral"
              : "Scan outcomes per group"}
        </caption>
        <thead>
          <tr>
            <th scope="col">{heat ? "Day" : view}</th>
            {columns.map((label) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, values]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {values.map(([v, total], i) => (
                <td
                  key={i}
                  data-label={columns[i]}
                  style={{
                    backgroundColor: total
                      ? "color-mix(in srgb, var(--jade) " +
                        (v / total) * 23 +
                        "%, transparent)"
                      : "transparent",
                  }}
                >
                  {heat ? (total ? v + "/" + total : "—") : v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Explore({ scans, inspect }) {
  const [expanded, expand] = useState(false);
  const [view, set] = useState(views[0]);
  const data = new Map();
  const dated = scans.filter((s) => s.evidence.timestamp);
  if (expanded)
    for (const s of scans)
      for (const name of new Set(groups(s.evidence, view))) {
        if (!data.has(name)) data.set(name, []);
        data.get(name).push(s);
      }
  const row = (s) => (
    <button
      className="control text-left"
      key={s.key}
      onClick={() => inspect(s)}
    >
      {s.evidence.timestamp
        ? new Date(s.evidence.timestamp).toLocaleString()
        : "Undated"}{" "}
      · {s.evidence.subject || s.evidence.sender || "Untitled"} ·{" "}
      {s.evidence.decision || s.evidence.outcome}
    </button>
  );
  return (
    <details
      onToggle={(e) => {
        if (e.target === e.currentTarget) expand(e.currentTarget.open);
      }}
      className="sheet audit-note"
    >
      <summary>Explore evidence · {scans.length} selected</summary>
      <p>
        {dated.length
          ? new Date(dated.at(-1).evidence.timestamp).toLocaleString() +
            " – " +
            new Date(dated[0].evidence.timestamp).toLocaleString()
          : "No timestamps"}{" "}
        · {scans.length - dated.length} undated
      </p>
      <select
        className="control"
        aria-label="Evidence view"
        value={view}
        onChange={(e) => set(e.target.value)}
      >
        {views.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      <p>
        Flagged includes warnings and quarantine. Groups may overlap. Times are
        local. Only retained snapshots are available.
      </p>
      {expanded && view !== "Investigation history" && (
        <Matrix view={view} scans={scans} data={data} />
      )}
      <div key={view} className="evidence-groups">
        {!expanded ? null : view === "Investigation history" ? (
          scans
            .flatMap((s) =>
              [s.evidence, ...s.history].map((event, i) => ({ s, event, i })),
            )
            .sort((a, b) => b.event.timestamp.localeCompare(a.event.timestamp))
            .map(({ s, event, i }) => (
              <div key={s.key + "-" + i}>
                {i === 0 ? (
                  row(s)
                ) : (
                  <p>
                    Earlier · {event.timestamp || "Undated"} ·{" "}
                    <bdi>{s.evidence.subject || s.evidence.sender}</bdi> ·{" "}
                    {event.outcome} · {event.score ?? "—"}/100 ·{" "}
                    {event.findingCount} findings
                  </p>
                )}
              </div>
            ))
        ) : data.size ? (
          [...data]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([name, items]) => {
              const flagged = items.filter((s) =>
                ["QUARANTINE", "WARNING_BANNER"].includes(s.evidence.outcome),
              ).length;
              return (
                <details key={name}>
                  <summary className="group-summary">
                    <bdi>{name}</bdi>
                    <span>
                      {flagged}/{items.length} flagged
                    </span>
                    <meter
                      aria-label="Flagged fraction"
                      max={items.length}
                      value={flagged}
                    />
                  </summary>
                  {items.map(row)}
                </details>
              );
            })
        ) : (
          <p>No matching evidence supplied.</p>
        )}
      </div>
    </details>
  );
}
