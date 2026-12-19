export const labels = {
  QUARANTINE: "Quarantined",
  WARNING_BANNER: "Warning",
  SAFE_INBOX: "Low risk",
  UNKNOWN: "Unknown",
};
type Row = Record<string, unknown>;
function row(v: unknown): Row {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};
}
function field(v: unknown) {
  return typeof v === "string" ? v.trim().slice(0, 512) : "";
}
function normalize(value: unknown, address = "", demo = false) {
  const data = row(value),
    action = row(data.actionAssurance),
    auth = row(data.authentication);
  const sender =
    field(data.email) || field(data.sender) || address.slice(0, 512);
  const subject = field(data.subject) || field(data.subjectKey);
  const ts = data.ts;
  const timestamp =
    typeof ts === "number" &&
    Number.isSafeInteger(ts) &&
    ts > 0 &&
    ts <= 8640000000000000
      ? new Date(ts).toISOString()
      : "";
  const messageId = field(data.messageId) || field(data.internetMessageId);
  const outcome =
    typeof data.outcome === "string" && Object.hasOwn(labels, data.outcome)
      ? (data.outcome as keyof typeof labels)
      : "UNKNOWN";
  const score =
    typeof data.score === "number" &&
    Number.isFinite(data.score) &&
    data.score >= 0 &&
    data.score <= 100
      ? data.score
      : null;
  const findings = Object.entries(row(data.summary))
    .flatMap(([category, items]) =>
      Array.isArray(items)
        ? items
            .map((item) => ({
              category: field(category),
              label: field(row(item).label),
              delta:
                typeof item?.delta === "number" && Number.isFinite(item.delta)
                  ? item.delta
                  : null,
            }))
            .filter((f) => f.label)
        : [],
    )
    .slice(0, 100);
  const source = demo ? "Simulation" : "Extension";
  const evidence = {
    source,
    messageId,
    timestamp,
    sender,
    subject,
    outcome,
    score,
    action: field(action.requestedAction),
    decision: field(action.decision),
    reason: field(action.reason),
    spf: field(auth.spf),
    dkim: field(auth.dkim),
    dmarc: field(auth.dmarc),
    findings,
  };
  const key = JSON.stringify([
    source,
    messageId || [
      sender,
      field(data.subjectKey) || subject,
      timestamp || evidence,
    ],
  ]);
  return { key, evidence };
}
export type Scan = ReturnType<typeof normalize>;
export function readScans(payload: unknown, demo = false) {
  const data = row(payload),
    records = new Map<string, Scan>();
  for (const [email, item] of Object.entries(row(data.scanResultsByEmail))) {
    if (Object.keys(row(item)).length) {
      const s = normalize(item, email, demo);
      records.set(s.key, s);
    }
  }
  const last = normalize(data.lastScan, "", demo);
  if (last.evidence.sender || last.evidence.messageId)
    records.set(last.key, last);
  return [...records.values()];
}
export function merge(history: Scan[], incoming: Scan[]) {
  const map = new Map(history.map((s) => [s.key, s]));
  for (const s of incoming) {
    const previous = map.get(s.key);
    if (
      previous?.evidence.timestamp &&
      s.evidence.timestamp &&
      previous.evidence.timestamp > s.evidence.timestamp
    )
      continue;
    map.set(s.key, s);
  }
  return [...map.values()]
    .sort((a, b) => b.evidence.timestamp.localeCompare(a.evidence.timestamp))
    .slice(0, 250);
}
export function serialize(scan: Scan) {
  return JSON.stringify(scan.evidence);
}
export async function digest(scan: Scan) {
  if (!globalThis.crypto?.subtle) return "Unavailable";
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(serialize(scan)),
  );
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
