import { useRef, useState } from "react";
const decisions = ["warningOrQuarantine", "quarantineOnly"];
const counts = ["tp", "fp", "tn", "fn"];
const count = (n) => Number.isSafeInteger(n) && n >= 0;
function readStudy(input) {
  const { version, planned, missing, complete } = input;
  if (
    !/^\d+\.\d+\.\d+$/.test(version) ||
    typeof version !== "string" ||
    !count(planned) ||
    !planned ||
    planned > 1000000 ||
    !Array.isArray(missing) ||
    complete !== (missing.length === 0) ||
    input.all.scans + missing.length !== planned
  )
    throw Error();
  const result = { version, planned };
  for (const key of ["all", "gmail", "outlook"]) {
    const data = input[key];
    if (!count(data.scans)) throw Error();
    const summary = { scans: data.scans };
    for (const rule of decisions) {
      const m = data[rule];
      if (
        !counts.every((k) => count(m[k])) ||
        counts.reduce((n, k) => n + m[k], 0) !== data.scans
      )
        throw Error();
      summary[rule] = Object.fromEntries(counts.map((k) => [k, m[k]]));
    }
    const a = summary.warningOrQuarantine,
      b = summary.quarantineOnly;
    if (b.tp > a.tp || b.fp > a.fp || a.tp + a.fn !== b.tp + b.fn)
      throw Error();
    result[key] = summary;
  }
  for (const rule of decisions)
    for (const k of counts) {
      if (
        result.all[rule][k] !==
        result.gmail[rule][k] + result.outlook[rule][k]
      )
        throw Error();
    }
  return result;
}
function rate(n, d) {
  return d
    ? n + " / " + d + " (" + ((100 * n) / d).toFixed(1) + "%)"
    : "No cases";
}
export function Study() {
  const [report, set] = useState(null),
    [error, fail] = useState(false);
  const [provider, choose] = useState("all");
  const generation = useRef(0);
  const picker = useRef(null);
  async function load(file) {
    const id = ++generation.current;
    set(null);
    fail(false);
    choose("all");
    if (!file) return;
    try {
      if (file.size > 2000000) throw Error();
      const study = readStudy(JSON.parse(await file.text()));
      if (id === generation.current) set(study);
    } catch {
      if (id === generation.current) fail(true);
    }
  }
  const group = report?.[provider];
  return (
    <details className="audit-note">
      <summary>Review a mailbox study</summary>
      <p>
        Choose the aggregate JSON from the extension’s mailbox-study report
        command. This page reads counts locally. Keep individual emails and scan
        exports private.
      </p>
      <label>
        Study report (.json, up to 2 MB)
        <input
          ref={picker}
          className="block my-3 max-w-full"
          type="file"
          accept=".json,application/json"
          onChange={(e) => load(e.target.files[0])}
        />
      </label>
      {error && (
        <p role="alert">
          Check the file size, format and provider totals. Choose a single study
          report.
        </p>
      )}
      {report && (
        <>
          <p role="status">
            Version {report.version} · {report.all.scans} of {report.planned}{" "}
            planned cases recorded.{" "}
            {report.planned !== report.all.scans
              ? "Incomplete study. Rates cover recorded cases only."
              : "Rates describe this sample."}
          </p>
          <label>
            Mail provider{" "}
            <select
              className="control"
              value={provider}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="all">Both providers</option>
              <option value="gmail">Gmail</option>
              <option value="outlook">Outlook</option>
            </select>
          </label>
          {decisions.map((rule) => {
            const { tp, fp, fn, tn } = group[rule];
            return (
              <section key={rule} className="my-4">
                <h3>
                  {rule === "quarantineOnly"
                    ? "Quarantine only"
                    : "Warning or quarantine"}
                </h3>
                <p>Phishing detected · {rate(tp, tp + fn)}</p>
                <p>Legitimate mail flagged · {rate(fp, fp + tn)}</p>
                <p>Precision · {rate(tp, tp + fp)}</p>
              </section>
            );
          })}
          <button
            className="control"
            type="button"
            onClick={() => {
              picker.current.value = "";
              load(null);
              picker.current.focus();
            }}
          >
            Clear report
          </button>
        </>
      )}
    </details>
  );
}
