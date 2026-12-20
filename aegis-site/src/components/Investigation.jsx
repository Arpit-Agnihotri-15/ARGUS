import { tone } from "./Analytics";
import { useEffect, useState, useRef } from "react";
import {
  digest,
  serialize,
  labels,
  analysis,
  recommendation,
  serializeBatch,
} from "../evidence.ts";
export function ExportButton({ scans, batch = false }) {
  const [status, set] = useState("");
  return (
    <>
      <button
        className="control"
        disabled={!scans.length || status === "Preparing…"}
        onClick={async () => {
          try {
            set("Preparing…");
            const pdf = await import("../utils/pdfGenerator.js");
            await pdf.downloadReport(scans, batch);
            set("");
          } catch {
            set("Download failed. Try again.");
          }
        }}
      >
        Download PDF
      </button>
      {batch && (
        <button
          className="control"
          disabled={!scans.length}
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([serializeBatch(scans)], { type: "application/json" }),
            );
            const a = document.createElement("a");
            a.href = url;
            a.download = "AEGIS-selection.json";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
          }}
        >
          Batch JSON
        </button>
      )}
      <span role="status">{status}</span>
    </>
  );
}
export function Investigation({ scan, onBack, position, total, move }) {
  const e = scan.evidence;
  const modal = useRef(null);
  useEffect(() => {
    const el = modal.current;
    el.showModal();
    return () => el.close();
  }, []);
  const scale = Math.max(1, ...e.findings.map((f) => Math.abs(f.delta ?? 0)));

  const [category, filter] = useState("");
  const [copyStatus, copy] = useState("");
  const [hash, set] = useState("");
  useEffect(() => {
    let active = true;
    digest(scan)
      .catch(() => "Unavailable")
      .then((value) => {
        if (active) set(value);
      });
    return () => {
      active = false;
    };
  }, [scan]);
  return (
    <dialog
      aria-labelledby="investigation-title"
      className="inspector"
      ref={modal}
      onCancel={onBack}
      onClick={(event) => {
        if (event.target === modal.current) onBack();
      }}
    >
      <article>
        <header>
          <span className="eyeline">
            {e.source} · Snapshot · {labels[e.outcome]}
          </span>
          <button
            autoFocus
            className="control"
            aria-label="Close investigation"
            onClick={onBack}
          >
            Close ×
          </button>
        </header>
        <div className="p-5 sm:p-7 space-y-6">
          {position >= 0 && total > 1 && (
            <div className="flex items-center justify-between text-sm">
              <button
                className="control"
                disabled={position === 0}
                onClick={() => move(position - 1)}
              >
                ← Previous
              </button>
              <span className="text-muted">
                {position + 1} of {total}
              </span>
              <button
                className="control"
                disabled={position === total - 1}
                onClick={() => move(position + 1)}
              >
                Next →
              </button>
            </div>
          )}
          <div className="identity">
            <svg
              className="trust-dial"
              viewBox="0 0 180 116"
              role="img"
              aria-label={
                e.score === null
                  ? "Trust unavailable"
                  : "Trust " + e.score + " out of 100"
              }
            >
              <path
                d="M14 88 A76 76 0 0 1 166 88"
                fill="none"
                stroke="currentColor"
                opacity=".13"
                strokeWidth="10"
              />
              {e.score !== null && (
                <path
                  pathLength="100"
                  d="M14 88 A76 76 0 0 1 166 88"
                  fill="none"
                  stroke="currentColor"
                  className="text-mint"
                  strokeWidth="10"
                  strokeDasharray={e.score + " 100"}
                />
              )}
              {Array.from({ length: 21 }, (_, i) => (
                <path
                  key={i}
                  d={i % 5 ? "M90 22v4" : "M90 22v9"}
                  transform={"rotate(" + (i * 9 - 90) + " 90 88)"}
                  stroke="currentColor"
                  opacity=".6"
                />
              ))}
              <g fill="currentColor" textAnchor="middle" fontSize="13">
                <text x="90" y="76" fontSize="29" fontWeight="650">
                  {e.score === null ? "--" : +e.score.toFixed(2)}
                </text>
                <text x="90" y="98">
                  Trust
                </text>
                <text x="14" y="108">
                  0
                </text>
                <text x="165" y="108">
                  100
                </text>
              </g>
            </svg>
            <div className="min-w-0">
              <h2 id="investigation-title" className="text-xl font-semibold">
                <bdi>{e.subject || "Subject unavailable"}</bdi>
              </h2>
              <p className="text-muted mt-1">
                <bdi>{e.sender || "Sender unavailable"}</bdi>
              </p>
              <p className="caption">
                {e.score === null
                  ? "Score unavailable"
                  : "Higher trust means lower estimated risk"}{" "}
                ·{" "}
                {e.timestamp
                  ? new Date(e.timestamp).toLocaleString()
                  : "Time unavailable"}
              </p>
            </div>
          </div>
          <div className="decision" style={{ "--tone": tone[e.outcome] }}>
            <span className="font-semibold">
              <bdi>{e.decision || "Decision unavailable"}</bdi> ·{" "}
              <bdi>{e.action || "Action unavailable"}</bdi>
            </span>
            <p className="mt-1">
              <bdi>{e.reason || "No reason supplied."}</bdi>
            </p>
          </div>
          <p className="font-medium">{recommendation(e)}</p>
          <dl className="grid grid-cols-3 gap-2">
            {Object.entries({ SPF: e.spf, DKIM: e.dkim, DMARC: e.dmarc }).map(
              ([label, value]) => (
                <div key={label} className="bg-panel2 p-3 rounded-lg">
                  <dt className="caption">{label}</dt>
                  <dd className="text-sm">
                    <bdi>{value || "Unavailable"}</bdi>
                  </dd>
                </div>
              ),
            )}
          </dl>
          <section className="membranes">
            <h2 className="text-xl font-semibold">Membrane analysis</h2>
            <p className="caption mb-3">
              Grouped by the dashboard from reported categories. Missing
              evidence does not indicate a pass.
            </p>
            {analysis(e).map((g) => (
              <details key={g.id}>
                <summary>
                  <span className="text-mint">{g.id}</span>
                  <strong>{g.name}</strong>
                  <small>
                    {g.indexes.length
                      ? g.indexes.length +
                        " finding" +
                        (g.indexes.length === 1 ? "" : "s")
                      : g.detail
                        ? "Reported"
                        : g.id === "M5"
                          ? "Local JSON"
                          : "No data"}
                  </small>
                </summary>
                <p className="text-muted">{g.hint}</p>
                {g.detail && (
                  <p>
                    <bdi>{g.detail}</bdi>
                  </p>
                )}
                {g.indexes.map((i) => {
                  const f = e.findings[i];
                  return (
                    <p key={i}>
                      <bdi>{f.label}</bdi>{" "}
                      {f.delta !== null && <strong>({f.delta} pts)</strong>}
                    </p>
                  );
                })}
              </details>
            ))}
          </section>
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Reported findings</h2>
            <p className="caption">
              {e.score === null
                ? "Score unavailable"
                : "Higher trust means lower estimated risk"}{" "}
              · Bar length shows the relative size of each reported point
              change. These may explain only part of the score.
            </p>
            {!e.findings.length && (
              <p>No findings supplied. This does not establish safety.</p>
            )}
            {e.findings.length > 0 && (
              <select
                aria-label="Filter findings"
                className="control max-w-full"
                value={category}
                onChange={(ev) => filter(ev.target.value)}
              >
                <option value="">All reported checks</option>
                {[...new Set(e.findings.map((f) => f.category))].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            )}
            {e.findings
              .filter((f) => !category || category === f.category)
              .map((f, i) => (
                <div key={i} className="border-t border-line pt-3">
                  <span className="text-mint">
                    <bdi>{f.category}</bdi> ·{" "}
                    {f.delta ?? "No score change supplied"}
                  </span>
                  {f.delta !== null && (
                    <div className="impact">
                      <i
                        style={{
                          width: (Math.abs(f.delta) / scale) * 100 + "%",
                          background:
                            f.delta < 0 ? "var(--coral)" : "var(--jade)",
                        }}
                      />
                    </div>
                  )}
                  <p>
                    <bdi>{f.label}</bdi>
                  </p>
                </div>
              ))}
          </section>
          <p className="text-amber text-sm">
            Verify sensitive requests through a known contact method, even when
            authentication passes.
          </p>
          <section className="sheet space-y-4">
            <h2>Evidence record</h2>
            <p className="text-muted">
              SHA-256 of the downloadable JSON. This checksum can detect changes
              to that file. It cannot prove who sent the email. Text fields are
              limited to 512 characters and records to 100 findings.
            </p>
            <code className="block break-all text-sm">
              {hash || "Calculating…"}
            </code>
            <div className="flex flex-wrap gap-3">
              <a
                download="AEGIS-record.json"
                className="control"
                href={
                  "data:application/json;charset=utf-8," +
                  encodeURIComponent(serialize(scan))
                }
              >
                Download JSON
              </a>
              {hash.length === 64 && (
                <button
                  className="control"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(hash);
                      copy("Copied");
                    } catch {
                      copy("Select the checksum above to copy it manually");
                    }
                  }}
                >
                  Copy checksum
                </button>
              )}
              <ExportButton scans={[scan]} />
              <span role="status">{copyStatus}</span>
            </div>
          </section>
        </div>
      </article>
    </dialog>
  );
}
