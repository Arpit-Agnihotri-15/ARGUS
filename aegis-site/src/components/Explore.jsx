import { useState } from "react";
import { analysis, labels } from "../evidence.ts";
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
const guides = {
  Authentication:
    "Which sender checks passed? A missing result means the provider supplied no usable evidence.",
  Membranes:
    "Which checks raised findings? One message can appear in multiple layers.",
  Coverage:
    "Which checks were unavailable or skipped? Review these gaps before relying on a verdict.",
  "Sender risk":
    "Which addresses sent flagged messages? Compare counts with total volume.",
  "Actions by risk":
    "Which requests need verification? Review sensitive actions before responding.",
  Providers:
    "How do outcomes vary by mailbox? The counts cover the current selection.",
  "Score changes":
    "Which findings changed trust? Combined penalties appear once per message and group.",
  "Risk by hour":
    "When were messages flagged? Each cell shows flagged messages out of all scans in local time.",
  "Investigation history":
    "What changed after a rescan? Earlier entries contain only retained summaries.",
};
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
        .filter((f) => f.delta !== null && f.delta !== 0)
        .map((f) => f.label + " · " + f.delta + " pts");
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
function Matrix({ view, scans, data, row }) {
  const [selection, select] = useState(null);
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
        return [count, entries.length, entries];
      }),
    ]);
  } else if (auth) {
    rows = ["spf", "dkim", "dmarc"].map((key) => [
      key.toUpperCase(),
      columns.map((_, i) => {
        const matches = scans.filter(({ evidence: e }) => {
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
        });
        return [matches.length, scans.length, matches];
      }),
    ]);
  } else {
    rows = [...data].map(([label, items]) => [
      label,
      ["SAFE_INBOX", "WARNING_BANNER", "QUARANTINE", "UNKNOWN"].map((kind) => {
        const matches = items.filter((s) => s.evidence.outcome === kind);
        return [matches.length, items.length, matches];
      }),
    ]);
  }
  const chosen = rows.find(([label]) => label === selection?.label)?.[1][
    selection?.index
  ]?.[2];
  if (!rows.length) return <p>No matching evidence in this selection.</p>;
  return (
    <>
      {" "}
      <div
        className="matrix-scroll"
        role="region"
        aria-label={view + " comparison"}
        tabIndex={0}
      >
        <table
          className={
            heat || auth ? "audit-matrix" : "audit-matrix outcome-table"
          }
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
                {values.map(([v, total, matches], i) => (
                  <td key={i} data-label={columns[i]}>
                    {matches.length ? (
                      <button
                        type="button"
                        className="matrix-value"
                        data-tone={
                          heat
                            ? v
                              ? "risk"
                              : "neutral"
                            : i === 0
                              ? "good"
                              : i === 1 || (!auth && i === 2)
                                ? "risk"
                                : "neutral"
                        }
                        aria-label={
                          label +
                          " · " +
                          columns[i] +
                          " · " +
                          matches.length +
                          " messages"
                        }
                        aria-pressed={
                          selection?.label === label && selection.index === i
                        }
                        onClick={() => select({ label, index: i })}
                      >
                        {heat ? v + "/" + total : v}
                      </button>
                    ) : (
                      <span className="text-muted">{heat ? "—" : "0"}</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="evidence-groups" aria-live="polite">
        {chosen?.length ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {selection.label} · {columns[selection.index]} · {chosen.length}{" "}
                messages
              </strong>
              <button className="control" onClick={() => select(null)}>
                Clear selection
              </button>
            </div>
            {chosen.map(row)}
          </>
        ) : (
          <p>Select a count to review the matching messages here.</p>
        )}
      </div>
    </>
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
      className="control text-left evidence-message"
      key={s.key}
      onClick={() => inspect(s)}
    >
      {s.evidence.timestamp
        ? new Date(s.evidence.timestamp).toLocaleString()
        : "Undated"}{" "}
      · {s.evidence.subject || s.evidence.sender || "Untitled"} ·{" "}
      <strong>
        {labels[s.evidence.outcome]} · {s.evidence.score ?? "—"}/100 ↗
      </strong>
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
      <div className="evidence-toolbar">
        <label>
          Compare by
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
        </label>
        <span>
          {
            scans.filter((s) =>
              ["QUARANTINE", "WARNING_BANNER"].includes(s.evidence.outcome),
            ).length
          }{" "}
          flagged · warnings and quarantine
        </span>
      </div>
      <p>{guides[view]}</p>
      {expanded &&
        (view !== "Investigation history" ? (
          <Matrix key={view} view={view} scans={scans} data={data} row={row} />
        ) : (
          <div className="evidence-groups">
            {scans
              .flatMap((s) =>
                [s.evidence, ...s.history].map((event, i) => ({ s, event, i })),
              )
              .sort((a, b) =>
                b.event.timestamp.localeCompare(a.event.timestamp),
              )
              .map(({ s, event, i }) => (
                <div key={s.key + "-" + i}>
                  {i === 0 ? (
                    row(s)
                  ) : (
                    <p>
                      Earlier · {event.timestamp || "Undated"} ·{" "}
                      <bdi>{s.evidence.subject || s.evidence.sender}</bdi> ·{" "}
                      {labels[event.outcome]} · {event.score ?? "—"}/100 ·{" "}
                      {event.findingCount} findings
                    </p>
                  )}
                </div>
              ))}
          </div>
        ))}
    </details>
  );
}
