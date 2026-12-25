import { changedScan } from "../evidence.ts";
import { explain, origins } from "../evidence.ts";
import { tone } from "./Analytics";
import { useEffect, useState, useRef } from "react";
import {
  digest,
  serialize,
  labels,
  analysis,
  exportName,
  interpretation,
  recommendation,
  serializeBatch,
} from "../evidence.ts";
function printView(scans) {
  const tab = window.open("about:blank", "_blank");
  if (!tab) return false;
  tab.opener = null;
  const doc = tab.document;
  doc.title = exportName(scans, scans.length > 1, "pdf");
  function line(tag, text, parent = doc.body) {
    const el = doc.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  line(
    "style",
    "body{font:16px/1.6 system-ui;color:#132d32;margin:3rem auto;padding:0 1rem;max-width:54rem;overflow-wrap:anywhere}h1,h2{line-height:1.2}article{border-top:3px solid #08755b;margin:2rem 0} h3{color:#006856}p{white-space:pre-wrap;unicode-bidi:plaintext}button{padding:1rem;cursor:pointer}@media print{button{display:none}article+article{break-before:page}h2,h3{break-after:avoid}body{margin:0}}",
    doc.head,
  );
  line("button", "Print / Save as PDF").onclick = () => tab.print();
  line("h1", "A.E.G.I.S. · Private investigation");
  line(
    "p",
    scans.length +
      " selected · " +
      new Date().toISOString() +
      " · Contains message metadata. Review before sharing.",
  );
  for (const { evidence: e, history = [] } of scans) {
    const article = line("article", "");
    const add = (v) => line("p", v, article);
    line("h2", e.subject || "Untitled message", article);
    add(
      e.source +
        " · " +
        (e.sender || "Sender unavailable") +
        " · " +
        (e.timestamp || "Time unavailable"),
    );
    add(
      "Scan " +
        (e.scanId || "unavailable") +
        " · Provider " +
        (e.mailProvider || e.provider || "unavailable") +
        " · Version " +
        (e.engineVersion || "unknown"),
    );
    line(
      "h3",
      labels[e.outcome] + " · Trust " + (e.score ?? "—") + "/100",
      article,
    );
    add(recommendation(e));
    add(explain(e).text);
    for (const prior of history)
      add(
        [
          "Previous scan",
          prior.scanId,
          prior.timestamp,
          labels[prior.outcome],
          prior.score ?? "Unavailable",
        ].join(" · "),
      );
    add(origins(e).join(" · "));
    add(
      ["spf", "dkim", "dmarc"]
        .map((k) => k.toUpperCase() + " " + (e[k] || "unavailable"))
        .join(" · "),
    );
    for (const g of analysis(e)) {
      line("h3", g.id + " · " + g.name, article);
      if (g.detail) add(g.detail);
      for (const i of g.indexes) {
        const f = e.findings[i];
        add(f.label + " · " + (f.delta ?? "unknown") + " pts");
      }
    }
    for (const a of e.actions)
      add([a.label, a.decision, a.reason, ...a.steps].join(" · "));
    add("Coverage · " + (e.scanCoverage.mode || "Unspecified"));
    for (const [label, items] of [
      ["Completed", e.scanCoverage.completed],
      ["Unavailable", e.scanCoverage.unavailable],
      ["Skipped", e.skippedChecks],
    ])
      if (items.length) add(label + " · " + items.join(", "));
    add(
      "Local report. See JSON for the exact normalized fields. This report cannot establish authorship or custody.",
    );
  }
  return true;
}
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
      <button
        className="control"
        disabled={!scans.length}
        onClick={() => {
          if (!printView(scans)) set("Allow popups to open the print preview.");
        }}
      >
        Print with system fonts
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
            a.download = exportName(scans, true, "json");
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
export function Investigation({
  latest,
  refresh,
  scan,
  onBack,
  position,
  total,
  move,
}) {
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
        <div className="p-4 sm:p-6 space-y-4">
          {latest && changedScan(latest.evidence, e) && (
            <div role="alert" className="audit-note">
              <strong>
                Newer scan available · {labels[latest.evidence.outcome]} ·{" "}
                {latest.evidence.score ?? "—"}/100
              </strong>
              <p>
                Viewing an earlier snapshot. Downloads here refer to that
                snapshot.
              </p>
              <button className="control" onClick={refresh}>
                View latest scan
              </button>
            </div>
          )}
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
            <TrustRing evidence={e} />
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
          {e.retryDomainChecks && (
            <p className="text-amber text-sm">
              Partial scan · Domain checks incomplete. Use Rescan in the
              extension.
            </p>
          )}
          {e.scanCoverage.mode === "partial" && !e.retryDomainChecks && (
            <p className="text-amber">
              Partial scan · Review unavailable checks before acting.
            </p>
          )}
          {(e.scanId ||
            e.engineVersion ||
            e.scanCoverage.mode ||
            e.scanCoverage.unavailable.length > 0) && (
            <details className="sheet break-words">
              <summary className="cursor-pointer">
                Scan details · {e.scanCoverage.mode || "Coverage unspecified"} ·{" "}
                {e.scanCoverage.unavailable.length} unavailable
              </summary>
              <p>Scan ID · {e.scanId || "Unavailable"}</p>
              <p>
                Provider · {e.mailProvider || e.provider || "Unavailable"} ·
                Engine {e.engineVersion || "unknown"} ·{" "}
                {e.scanDurationMs === null
                  ? "Duration unavailable"
                  : e.scanDurationMs + " ms"}
              </p>
              <p>
                Completed ·{" "}
                {e.scanCoverage.completed.join(" · ") || "None reported"}
              </p>
              <p>
                Unavailable ·{" "}
                {e.scanCoverage.unavailable.join(" · ") || "None reported"}
              </p>
            </details>
          )}
          <details className="audit-note">
            <summary>Score calculation and evidence sources</summary>
            <p>{explain(e).text}</p>
            <p>
              Trust points reflect the checks applied to this message. They do
              not estimate the probability of safety.
            </p>
            {e.findings.map((f, i) => (
              <div key={i}>
                <span>
                  {f.label} ·{" "}
                  {f.delta === null
                    ? "Supporting evidence"
                    : f.delta === 0
                      ? "No change"
                      : f.delta + " pts"}
                </span>
                {e.score !== null && f.delta !== null && (
                  <meter
                    aria-label={
                      "Running total of reported changes after " + f.label
                    }
                    min={0}
                    max={100}
                    value={Math.max(
                      0,
                      Math.min(
                        100,
                        100 +
                          e.findings
                            .slice(0, i + 1)
                            .reduce((a, v) => a + (v.delta ?? 0), 0),
                      ),
                    )}
                  />
                )}
              </div>
            ))}
            <p>{origins(e).join(" · ")}</p>
            {e.skippedChecks.length > 0 && (
              <p>Skipped · {e.skippedChecks.join(", ")}</p>
            )}
            {e.actions.map((a, i) => (
              <p key={i}>
                {a.label} · {a.decision} · {a.steps.join(" · ")}
              </p>
            ))}
          </details>
          {scan.history?.length > 0 && (
            <details className="audit-note">
              <summary>Compare scans · {scan.history.length} earlier</summary>
              {[e, ...scan.history].map((v, i) => (
                <p key={i}>
                  {i ? "Earlier" : "Current snapshot"} · {v.timestamp} ·{" "}
                  {labels[v.outcome]} · {v.score ?? "—"}/100 ·{" "}
                  {v.findingCount ?? v.findings.length} findings · {v.scanId}
                </p>
              ))}
            </details>
          )}
          <Membranes evidence={e} hash={hash} />
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Reported findings</h2>
            <p className="caption">
              Bars compare the size of reported point changes. Findings may
              explain only part of the score.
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
                onClick={(ev) => {
                  ev.currentTarget.download = exportName([scan], false, "json");
                }}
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

function TrustRing({ evidence: e }) {
  const score = e.score;
  return (
    <div
      className="trust-ring"
      style={{
        "--ring": score === null ? "var(--text-muted)" : tone[e.outcome],
      }}
      role="img"
      aria-label={
        score === null ? "Trust unavailable" : "Trust " + score + " out of 100"
      }
    >
      <svg viewBox="0 0 120 120" fill="none" aria-hidden="true">
        <circle
          cx="60"
          cy="60"
          r="55"
          stroke="currentColor"
          strokeOpacity=".35"
          strokeDasharray="1 4.76"
          strokeWidth="3"
        />
        <circle
          cx="60"
          cy="60"
          r="47"
          stroke="currentColor"
          strokeOpacity=".12"
          strokeWidth="8"
        />
        {score > 0 && (
          <circle
            key={score}
            cx="60"
            cy="60"
            r="47"
            stroke="var(--ring)"
            pathLength="100"
            strokeDasharray={score + " 100"}
            strokeLinecap="round"
            transform="rotate(-90 60 60)"
            strokeWidth="8"
          />
        )}
      </svg>
      <strong>{score === null ? "—" : +score.toFixed(2)}</strong>
      <small>Trust / 100</small>
    </div>
  );
}

import { symbols } from "./Symbols";
const titles = [
  "History",
  "Identity",
  "Domains",
  "Language",
  "Action",
  "Record",
];
function Membranes({ evidence: e, hash }) {
  const [active, select] = useState(null);
  const ref = useRef(null);
  const groups = analysis(e);
  const g = groups[active];
  useEffect(() => {
    if (active === null) return;
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, [active]);
  const address = e.sender || "Sender unavailable";
  const context = [
    address,
    address,
    e.sender.includes("@") ? e.sender.split("@").pop() : address,
    e.subject || "Subject unavailable",
    e.actions.length
      ? e.actions.length +
        " requested action" +
        (e.actions.length === 1 ? "" : "s")
      : e.action || "Action unavailable",
    e.messageId || "Message ID unavailable",
  ];
  return (
    <section className="membranes">
      <h2 className="text-lg font-semibold">Membrane analysis</h2>
      <p className="caption mb-3">Select a layer to review the evidence.</p>
      <div className="layers">
        {groups.slice(0, 6).map((group, i) => {
          const n = group.indexes.length;
          return (
            <button
              key={group.id}
              type="button"
              aria-haspopup="dialog"
              onClick={() => select(i)}
            >
              <span>
                {group.id}
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="1.65"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d={symbols[i]} />
                </svg>
              </span>
              <strong>{titles[i]}</strong>
              <small>
                {i === 1 && group.detail === "DNS only"
                  ? "DNS only"
                  : n
                    ? n + " finding" + (n === 1 ? "" : "s")
                    : group.detail
                      ? "Reported"
                      : i === 5
                        ? "Local JSON"
                        : "Unavailable"}
              </small>
            </button>
          );
        })}
      </div>
      {g && (
        <dialog
          ref={ref}
          className="layer-detail"
          aria-labelledby="layer-title"
          onCancel={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            select(null);
          }}
          onClick={(ev) => {
            if (ev.target === ref.current) select(null);
          }}
        >
          <article className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 id="layer-title" className="font-semibold text-lg">
                {g.id} · {g.name}
              </h3>
              <button className="control" onClick={() => select(null)}>
                Back
              </button>
            </div>
            <p className="text-mint">
              <bdi>{context[active]}</bdi>
            </p>
            {active === 1 && (
              <>
                <div>
                  <h4 className="font-semibold">
                    Message authentication
                    {e.provider && (
                      <>
                        {" "}
                        · <bdi>{e.provider}</bdi>
                      </>
                    )}
                  </h4>
                  {e.authSource && (
                    <p className="caption">
                      <bdi>{e.authSource}</bdi>
                    </p>
                  )}
                </div>
                <AuthRow values={e} />
                {e.authReason && (
                  <p>
                    <bdi>{e.authReason}</bdi>
                  </p>
                )}
                {Object.values(e.domainPolicy).some(Boolean) && (
                  <>
                    <h4 className="font-semibold">Domain policy · DNS</h4>
                    <AuthRow values={e.domainPolicy} />
                    <p className="caption">
                      Published DNS records describe the domain. Only the
                      message results above describe this email.
                    </p>
                  </>
                )}
              </>
            )}
            {[0, 2, 3].includes(active) && g.detail && <p>{g.detail}</p>}
            {active === 4 &&
              e.actions.map((a, i) => (
                <section className="bg-panel2 p-3 rounded-lg space-y-2" key={i}>
                  <h4 className="font-semibold">
                    <bdi>{a.label || "Request"}</bdi> ·{" "}
                    <bdi>{a.decision || "Decision unavailable"}</bdi>
                  </h4>
                  <p>
                    <bdi>{a.reason}</bdi>
                  </p>
                  {a.coverage !== null && (
                    <p className="caption">Evidence coverage {a.coverage}%</p>
                  )}
                  {a.steps.length > 0 && (
                    <ol className="list-decimal pl-4">
                      {a.steps.map((step, j) => (
                        <li key={j}>
                          <bdi>{step}</bdi>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            {active === 4 && !e.actions.length && (
              <p>
                <strong>{e.decision || "Decision unavailable"}</strong> ·{" "}
                <bdi>{e.reason || "No reason supplied."}</bdi>
              </p>
            )}
            {active === 5 && (
              <>
                <p>
                  {e.source} · {e.timestamp || "Time unavailable"} ·{" "}
                  {e.findings.length} findings
                </p>
                <code className="block break-all">
                  {hash || "Calculating…"}
                </code>
              </>
            )}
            {g.indexes.map((j) => {
              const f = e.findings[j];
              return (
                <div className="border-t border-line pt-3" key={j}>
                  <strong>
                    <bdi>{f.category}</bdi> ·{" "}
                    {f.delta === null ? "Points unavailable" : f.delta + " pts"}
                  </strong>
                  <p>
                    <bdi>{f.label}</bdi>
                  </p>
                </div>
              );
            })}
            <p className="bg-panel2 rounded-lg p-3">{interpretation(e, g)}</p>
            <p className="caption">
              Grouped from reported categories by the dashboard.
            </p>
          </article>
        </dialog>
      )}
    </section>
  );
}

function AuthRow({ values }) {
  return (
    <dl className="grid grid-cols-3 gap-2">
      {["spf", "dkim", "dmarc"].map((key) => {
        const value = values[key];
        const tint = /^pass$/i.test(value)
          ? "var(--jade)"
          : /^(fail|softfail)$/i.test(value)
            ? "var(--coral)"
            : "inherit";
        return (
          <div className="bg-panel2 rounded-lg p-2" key={key}>
            <dt className="caption">{key.toUpperCase()}</dt>
            <dd style={{ color: tint }} className="font-semibold">
              <bdi>{value || "Unavailable"}</bdi>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
