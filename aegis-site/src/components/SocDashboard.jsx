import { useState, useEffect } from "react";
import { examples } from "../demo.js";
import { labels, readScans, merge } from "../evidence.ts";
import { Investigation, ExportButton } from "./Investigation";
import { Analytics } from "./Analytics";
const samples = merge(
  [],
  examples.flatMap((lastScan) => readScans({ lastScan }, true)),
);
function History({ scans }) {
  const [filter, change] = useState("");
  const [term, search] = useState("");
  const [selected, select] = useState(null);
  const visible = scans.filter(
    ({ evidence: e }) =>
      (!filter || filter === e.outcome) &&
      (e.sender + " " + e.subject)
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  if (selected)
    return <Investigation scan={selected} onBack={() => select(null)} />;
  if (!scans.length)
    return (
      <section className="sheet">
        <h2>Waiting for the first scan</h2>
        <p className="text-muted mt-2">
          Open an email in Gmail or Outlook Web with the extension enabled in
          this browser profile. You can also explore six sample messages.
        </p>
        <a className="inline-block mt-4 text-mint" href="?view=scorecard#help">
          Extension setup →
        </a>
      </section>
    );
  return (
    <>
      <Analytics scans={scans} filter={filter} change={change} />
      <section className="sheet">
        <div className="flex gap-3 flex-wrap items-center mb-4">
          <h2 className="mr-auto">Scans ({visible.length})</h2>
          <input
            aria-label="Search sender or subject"
            className="control w-full sm:w-auto"
            placeholder="Search sender or subject"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <ExportButton scans={visible} />
        </div>
        {!visible.length && (
          <p>No matches. Try another search or choose All.</p>
        )}
        {visible.map((s) => (
          <button
            key={s.key}
            className="w-full text-left py-4 grid gap-2 sm:grid-cols-[1fr_auto] border-t border-line hover:bg-panel2"
            onClick={() => {
              select(s);
              window.scrollTo(0, 0);
            }}
          >
            <span className="min-w-0">
              <bdi className="block font-semibold">
                {s.evidence.subject || "Subject unavailable"}
              </bdi>
              <bdi className="text-muted text-sm">
                {s.evidence.sender || "Sender unavailable"}
              </bdi>
            </span>
            <span className="sm:text-right">
              <span
                className={
                  s.evidence.outcome === "QUARANTINE"
                    ? "text-rose"
                    : s.evidence.outcome === "WARNING_BANNER"
                      ? "text-amber"
                      : "text-white"
                }
              >
                {labels[s.evidence.outcome]} · {s.evidence.score ?? "—"}
              </span>
              <span className="block text-muted text-sm">
                {s.evidence.timestamp
                  ? new Date(s.evidence.timestamp).toLocaleString()
                  : "Time unavailable"}
              </span>
            </span>
          </button>
        ))}
      </section>
    </>
  );
}
function Legacy() {
  const key = "aegis_session_scans";
  const [present, set] = useState(() => {
    try {
      return !!localStorage.getItem(key);
    } catch {
      return false;
    }
  });
  return (
    present && (
      <p className="text-amber">
        Old dashboard history is still stored in this browser. It is excluded
        from new reports.{" "}
        <button
          className="underline"
          onClick={() => {
            localStorage.removeItem(key);
            set(false);
          }}
        >
          Delete old history
        </button>
      </p>
    )
  );
}
function Share() {
  const [qr, set] = useState("");
  useEffect(() => {
    let active = true;
    import("qrcode")
      .then((m) => m.default.toDataURL(location.origin + "/?view=dashboard"))
      .then((url) => {
        if (active) set(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return (
    <details>
      <summary className="cursor-pointer text-muted">
        Open this dashboard on another device
      </summary>
      <p>This QR shares the page address only. Scans stay on this device.</p>
      {qr && <img alt="Dashboard URL" src={qr} />}
    </details>
  );
}
export function SocDashboard({ bridge, demo, setDemo }) {
  return (
    <div className="page space-y-6">
      <div className="flex flex-wrap justify-between gap-4 items-center">
        <h1 className="text-3xl font-semibold">Security dashboard</h1>
        <button className="control" onClick={() => setDemo(!demo)}>
          {demo ? "Return to extension" : "Explore demo"}
        </button>
      </div>
      {demo ? (
        <p className="sheet text-amber">
          Simulation · Six fictional messages. Samples are separate from your
          extension scans.
        </p>
      ) : (
        <div className="sheet space-y-3">
          <p role="status" className="eyeline">
            {bridge.status} ·{" "}
            {bridge.updated
              ? "Last sync " + bridge.updated.toLocaleTimeString()
              : "No sync yet"}
          </p>
          <p>
            Up to 250 records stay in this tab’s memory until reload or
            clearing. Clearing pauses collection. Resuming can retrieve records
            again from the extension.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className="control"
              onClick={() => bridge.pause(!bridge.paused)}
            >
              {bridge.paused ? "Resume" : "Pause"}
            </button>
            <button className="control" onClick={bridge.clear}>
              Clear tab history
            </button>
          </div>
          <Legacy />
        </div>
      )}
      <History
        key={demo ? "demo" : bridge.scans.length ? "history" : "empty"}
        scans={demo ? samples : bridge.scans}
      />
      <Share />
    </div>
  );
}
