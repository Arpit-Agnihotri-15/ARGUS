import { Explore } from "./Explore";
import { SectionMotion } from "./SectionMotion";
import { useState, useEffect, useRef } from "react";
import { examples, study } from "../demo.js";
import { labels, readScans, merge } from "../evidence.ts";
import { Investigation, ExportButton } from "./Investigation";
import { Analytics, matches, tone } from "./Analytics";
const samples = merge(
  [],
  examples.flatMap((lastScan) => readScans({ lastScan }, true)),
);
const extended = merge(
  [],
  study.flatMap((lastScan) => readScans({ lastScan }, true)),
);
function History({ scans }) {
  const [filter, change] = useState(null);
  const [sort, order] = useState("Newest");
  const [term, search] = useState("");
  const [collapsed, collapse] = useState(false);
  const [selected, setSelected] = useState(null);
  const trigger = useRef(null);
  function select(next) {
    if (!selected && next) trigger.current = document.activeElement;
    setSelected(next);
    if (!next) requestAnimationFrame(() => trigger.current?.focus());
  }
  const visible = scans.filter(
    ({ evidence: e }) =>
      matches(e, filter) &&
      (e.sender + " " + e.subject)
        .toLowerCase()
        .includes(term.trim().toLowerCase()),
  );
  if (sort !== "Newest")
    visible.sort((a, b) => {
      const x = a.evidence.score,
        y = b.evidence.score;
      return x === null
        ? Number(y !== null)
        : y === null
          ? -1
          : sort === "Lowest trust"
            ? x - y
            : y - x;
    });
  const latest = selected && scans.find((s) => s.key === selected.key);
  const position = selected
    ? visible.findIndex((s) => s.key === selected.key)
    : -1;
  if (!scans.length)
    return (
      <section className="sheet">
        <div className="empty-art" aria-hidden="true">
          <svg
            width="56"
            height="56"
            viewBox="0 0 56 56"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
          >
            <rect x="6" y="12" width="44" height="32" rx="8" />
            <path d="m8 16 20 15 20-15" />
          </svg>
        </div>
        <h2 data-enter="right">Waiting for the first scan</h2>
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
      {selected && (
        <Investigation
          key={selected.key + selected.evidence.scanId}
          position={position}
          total={visible.length}
          move={(i) => select(visible[i])}
          scan={selected}
          latest={latest}
          refresh={() => select(latest)}
          onBack={() => select(null)}
        />
      )}
      <div className="flex flex-wrap gap-3 items-center">
        <button
          className="control"
          onClick={() => {
            search("");
            change({ kind: "Flagged", label: "Flagged" });
            requestAnimationFrame(() => {
              const el = document.getElementById("scan-list");
              el?.focus({ preventScroll: true });
              el?.scrollIntoView({ block: "start" });
            });
          }}
        >
          Review flagged messages ↓ · all senders
        </button>
        <span role="status" className="caption">
          Charts and exports · {visible.length} of {scans.length} scans
        </span>
        {(filter || term) && (
          <button
            className="control"
            onClick={() => {
              search("");
              change(null);
            }}
          >
            Show all scans
          </button>
        )}
      </div>
      {visible.length > 0 && (
        <div className="compact-analysis">
          <button
            className="control mb-3"
            aria-expanded={!collapsed}
            onClick={() => collapse(!collapsed)}
          >
            {collapsed ? "Show analytics" : "Hide analytics"}
          </button>
          <div hidden={collapsed}>
            <Analytics
              inspect={select}
              scans={scans.filter((s) => visible.includes(s))}
              filter={filter}
              change={change}
            />
          </div>
        </div>
      )}
      <Explore
        inspect={select}
        scans={scans.filter((s) => visible.includes(s))}
      />
      <section id="scan-list" tabIndex={-1} className="sheet scroll-mt-24">
        <div className="flex gap-3 flex-wrap items-center mb-4">
          <h2 className="mr-auto">Scans ({visible.length})</h2>
          <input
            aria-label="Search sender or subject"
            className="control w-full sm:w-auto"
            placeholder="Search sender or subject"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Sort messages"
            value={sort}
            onChange={(e) => order(e.target.value)}
            className="control"
          >
            <option>Newest</option>
            <option>Lowest trust</option>
            <option>Highest trust</option>
          </select>
          <ExportButton batch scans={visible} />
        </div>
        {(filter || term) && (
          <button
            className="control mb-3 text-mint"
            onClick={() => {
              change(null);
              search("");
            }}
          >
            Clear filters · {filter?.label || "Search"} ×
          </button>
        )}
        {!visible.length && (
          <p>No matches. Try another search or clear the filters.</p>
        )}
        {visible.map((s) => (
          <button
            key={s.key}
            className="scan-row w-full text-left py-4 grid gap-3 grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto] border-t border-line hover:bg-panel2"
            onClick={() => {
              select(s);
            }}
          >
            <span
              className="score-tile"
              style={{ color: tone[s.evidence.outcome] }}
            >
              {s.evidence.score ?? "—"}
            </span>
            <span className="min-w-0">
              <bdi className="block font-semibold">
                {s.evidence.subject || "Subject unavailable"}
              </bdi>
              <bdi className="text-muted text-sm">
                {s.evidence.sender || "Sender unavailable"}
              </bdi>
            </span>
            <span className="col-start-2 sm:col-start-auto sm:text-right">
              <span
                className={
                  s.evidence.outcome === "QUARANTINE"
                    ? "text-rose"
                    : s.evidence.outcome === "WARNING_BANNER"
                      ? "text-amber"
                      : "text-white"
                }
              >
                {labels[s.evidence.outcome]} ↗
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
  const [more, toggle] = useState(false);
  return (
    <SectionMotion className="page dashboard space-y-4">
      <div className="flex flex-wrap justify-between gap-4 items-center">
        <div>
          <p className="kicker mb-1">
            {demo
              ? more
                ? "Simulation · 84 fictional messages"
                : "Simulation · Six fictional messages"
              : "Extension · Tab history"}
          </p>
          <h1 className="dash-title max-w-5xl" data-enter>
            <span data-line>
              Security <em>dashboard</em>
            </span>
          </h1>
        </div>
        <button className="primary" onClick={() => setDemo(!demo)}>
          {demo ? "Return to extension" : "Explore demo"}
        </button>
      </div>
      {demo && (
        <div>
          <button className="control" onClick={() => toggle(!more)}>
            {more ? "Return to six examples" : "Explore 84 fictional messages"}
          </button>
          {more && (
            <p>
              Four weeks of repeated scenarios for chart exploration only. These
              are not accuracy measurements.
            </p>
          )}
        </div>
      )}
      {!demo && (
        <div className="sheet flex items-center justify-between flex-wrap gap-3">
          <p role="status" className="eyeline">
            {bridge.status} ·{" "}
            {bridge.updated
              ? "Last sync " + bridge.updated.toLocaleTimeString()
              : "No sync yet"}
          </p>
          <details className="text-sm text-muted">
            <summary className="cursor-pointer">Storage &amp; privacy</summary>
            <p className="max-w-sm">
              Up to 250 records stay in this tab’s memory until reload or
              clearing. Clearing pauses collection. Resuming can retrieve
              records again from the extension.
            </p>
          </details>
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
          <p className="caption">
            This tab retains up to 250 records. The extension supplies a recent
            cache of up to 50 sender entries. Earlier messages may be missing.
          </p>
          <Legacy />
        </div>
      )}
      <History
        key={
          demo
            ? more
              ? "extended"
              : "demo"
            : bridge.scans.length
              ? "history"
              : "empty"
        }
        scans={demo ? (more ? extended : samples) : bridge.scans}
      />
      <Share />
    </SectionMotion>
  );
}
