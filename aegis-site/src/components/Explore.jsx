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
export function Explore({ scans, inspect }) {
  const [expanded,expand]=useState(false);const [view, set] = useState(views[0]);
  const data = new Map();
  const dated = scans.filter((s) => s.evidence.timestamp);
  if(expanded)for (const s of scans)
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
    <details onToggle={e=>{if(e.target===e.currentTarget)expand(e.currentTarget.open)}} className="sheet audit-note">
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
      <div key={view} className="evidence-groups">
        {!expanded?null:view === "Investigation history" ? (
          scans.map(row)
        ) : data.size ? (
          [...data]
            .sort((a, b) => b[1].length - a[1].length)
            .map(([name, items]) => {
              const flagged = items.filter((s) =>
                ["QUARANTINE", "WARNING_BANNER"].includes(s.evidence.outcome),
              ).length;
              return (
                <details key={name}>
                  <summary>
                    <bdi>{name}</bdi> · {flagged}/{items.length} flagged{" "}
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
