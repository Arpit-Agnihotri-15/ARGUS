import { labels } from "../evidence.ts";
export function Analytics({ scans, filter, change }) {
  const counts = new Map();
  for (const { evidence } of scans) {
    for (const category of new Set(evidence.findings.map((f) => f.category))) {
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
  }
  const scored = scans
    .filter((s) => s.evidence.score !== null && s.evidence.timestamp)
    .slice(0, 20)
    .reverse();
  return (
    <section className="sheet space-y-5">
      <div className="flex justify-between items-center">
        <h2>Outcome distribution</h2>
        <button onClick={() => change("")} className="text-mint">
          All ({scans.length})
        </button>
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {Object.entries(labels).map(([key, label], i) => {
          const count = scans.filter((s) => s.evidence.outcome === key).length;
          return (
            <button
              key={key}
              aria-pressed={filter === key}
              className="control text-left"
              onClick={() => change(filter === key ? "" : key)}
            >
              <span className="flex justify-between">
                {label}
                <strong>{count}</strong>
              </span>
              <span className="block h-2 mt-3 bg-ink rounded-full">
                <span
                  className={
                    "block h-full rounded-full " +
                    ["bg-rose", "bg-amber", "bg-mint", "bg-muted"][i]
                  }
                  style={{ width: (100 * count) / scans.length + "%" }}
                />
              </span>
            </button>
          );
        })}
      </div>
      {counts.size > 0 && (
        <details>
          <summary className="cursor-pointer text-mint">
            Messages by reported finding
          </summary>
          <p className="text-sm text-muted py-2">
            Each message counts once per category. Categories may overlap.
          </p>
          {[...counts]
            .sort((a, b) => b[1] - a[1])
            .map(([name, count]) => (
              <div
                key={name}
                className="grid grid-cols-[1fr_1fr_auto] items-center gap-3 py-1 text-sm"
              >
                <bdi>{name || "Uncategorized"}</bdi>
                <span
                  className="bg-amber rounded h-2"
                  style={{ width: (100 * count) / scans.length + "%" }}
                />
                <span>{count}</span>
              </div>
            ))}
        </details>
      )}
      {scored.length > 0 && (
        <div>
          <p className="text-muted text-sm">
            Trust score · latest {scored.length} timestamped scores, oldest
            first · 0–100
          </p>
          <div className="flex items-end h-24 gap-1 border-b border-line">
            {scored.map(({ key, evidence: e }) => (
              <div
                key={key}
                className="bg-mint/70 rounded-t flex-1 max-w-12 min-h-px"
                title={e.timestamp + " · " + e.score}
                style={{ height: e.score + "%" }}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
