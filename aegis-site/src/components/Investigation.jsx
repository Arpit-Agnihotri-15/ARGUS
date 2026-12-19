import { useEffect, useState } from "react";
import { digest, serialize, labels } from "../evidence.ts";
export function ExportButton({ scans }) {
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
            await pdf.downloadReport(scans);
            set("");
          } catch {
            set("Download failed. Try again.");
          }
        }}
      >
        Download PDF
      </button>
      <span role="status">{status}</span>
    </>
  );
}
export function Investigation({ scan, onBack }) {
  const e = scan.evidence;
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
    <article className="space-y-6">
      <button className="control" onClick={onBack}>
        ← Back to scans
      </button>
      <div className="sheet space-y-3">
        <p className="eyeline">
          {e.source} · Snapshot · {labels[e.outcome]}
        </p>
        <h1 className="text-2xl font-bold">
          <bdi>{e.subject || "Subject unavailable"}</bdi>
        </h1>
        <p>
          <bdi>{e.sender || "Sender unavailable"}</bdi> ·{" "}
          {e.timestamp || "Time unavailable"}
        </p>
        <dl className="grid gap-4 sm:grid-cols-3">
          {Object.entries({
            "Trust score": e.score,
            "Requested action": e.action,
            Decision: e.decision,
            SPF: e.spf,
            DKIM: e.dkim,
            DMARC: e.dmarc,
          }).map(([label, value]) => (
            <div key={label} className="bg-panel2 p-4 rounded-lg">
              <dt className="text-muted text-sm">{label}</dt>
              <dd>
                <bdi>
                  {value === "" || value === null ? "Unavailable" : value}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Reason · <bdi>{e.reason || "Unavailable"}</bdi>
        </p>
        <p className="text-amber">
          Verify sensitive requests through a known contact method, even when
          authentication passes.
        </p>
      </div>
      <section className="sheet space-y-4">
        <h2>Reported findings</h2>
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
              <p>
                <bdi>{f.label}</bdi>
              </p>
            </div>
          ))}
      </section>
      <section className="sheet space-y-4">
        <h2>Evidence record</h2>
        <p className="text-muted">
          SHA-256 of the downloadable JSON. This checksum can detect changes to
          that file. It cannot prove who sent the email. Text fields are limited
          to 512 characters and records to 100 findings.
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
    </article>
  );
}
