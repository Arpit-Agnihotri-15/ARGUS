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

const stages = [
  [
    "Sender history",
    "Check whether the sender has contacted you before.",
    "sender history",
  ],
  [
    "Identity & authentication",
    "Compare the sender with the reply address.",
    "authentication",
    "sender mismatch",
    "spf",
    "dkim",
    "dmarc",
  ],
  [
    "Domain intelligence",
    "Check spelling and domain age against a known address.",
    "lookalike",
    "domain age",
    "domain intelligence",
  ],
  [
    "Language & intent",
    "Look for pressure to skip normal checks.",
    "urgency",
    "content",
    "language",
  ],
  [
    "Action assurance",
    "Confirm who authorized the requested action.",
    "bec / finance",
    "sensitive data",
    "action assurance",
  ],
  [
    "Evidence record",
    "Compare the downloaded JSON with the local SHA-256 below.",
  ],
  ["Other findings", "No membrane assignment available."],
];
export function analysis(e: Scan["evidence"]) {
  const auth = [
    ["SPF", e.spf],
    ["DKIM", e.dkim],
    ["DMARC", e.dmarc],
  ]
    .filter(([, v]) => v)
    .map((pair) => pair.join(" "))
    .join(" / ");
  const action = [e.action, e.decision, e.reason].filter(Boolean).join(" | ");
  const groups = stages.map(([name, hint], i) => ({
    id: i === 6 ? "Other" : "M" + i,
    name,
    hint,
    detail: i === 1 ? auth : i === 4 ? action : "",
    indexes: [] as number[],
  }));
  e.findings.forEach(({ category }, index) => {
    const explicit = /^M([0-5])\b/i.exec(category);
    const i = explicit
      ? Number(explicit[1])
      : stages.findIndex((row) =>
          row.slice(2).includes(category.toLowerCase()),
        );
    groups[i < 0 ? 6 : i].indexes.push(index);
  });
  return groups.filter((g) => g.id !== "Other" || g.indexes.length);
}
export function recommendation(e: Scan["evidence"]) {
  if (e.outcome === "QUARANTINE" || /block|deny|denied/i.test(e.decision))
    return "Leave links and attachments unopened. Ask your security team to review the message.";
  if (e.outcome === "WARNING_BANNER" || /verify/i.test(e.decision))
    return "Pause before acting. Confirm the request through a contact method you already trust.";
  if (e.outcome === "UNKNOWN")
    return "No classification supplied. Verify the sender independently before acting.";
  return "Confirm sensitive requests separately, even with a low-risk classification.";
}
export function overview(scans: Scan[]) {
  const scores = scans.flatMap(({ evidence: e }) =>
    e.score === null ? [] : [e.score],
  );
  return {
    records: scans.length,
    scored: scores.length,
    meanTrust: scores.length
      ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2))
      : null,
    outcomes: Object.fromEntries(
      Object.keys(labels).map((k) => [
        k,
        scans.filter((s) => s.evidence.outcome === k).length,
      ]),
    ),
  };
}
function record({ evidence: e }: Scan) {
  return {
    schema: "aegis.scan.v2",
    ...e,
    trustScale: { min: 0, max: 100, higher: "more trust" },
    normalization: {
      maxFieldLength: 512,
      maxFindings: 100,
      missing: "Empty string, null or UNKNOWN",
    },
    dashboardGrouping: analysis(e).map(({ id, name, indexes }) => ({
      id,
      name,
      findingIndexes: indexes,
    })),
  };
}
export function serializeBatch(scans: Scan[]) {
  return JSON.stringify(
    {
      schema: "aegis.selection.v1",
      exportedAt: new Date().toISOString(),
      summary: overview(scans),
      records: scans.map(record),
    },
    null,
    2,
  );
}
export function serialize(scan: Scan) {
  return JSON.stringify(record(scan), null, 2);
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

export function exportName(
  scans: Scan[],
  batch: boolean,
  format: "pdf" | "json",
) {
  const e = scans[0].evidence;
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const token = Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const kind = batch
    ? "selection-" + scans.length
    : e.outcome + "-" + (e.timestamp.slice(0, 10) || "undated");
  return ["AEGIS", e.source, kind, stamp, token].join("-") + "." + format;
}

export function interpretation(
  e: Scan["evidence"],
  g: ReturnType<typeof analysis>[number],
) {
  const categories = g.indexes.map((i) => e.findings[i].category.toLowerCase());
  switch (g.id) {
    case "M0":
      return g.indexes.length
        ? "Compare the sender history below with a previous conversation before relying on familiarity."
        : "No sender history was supplied. Compare this exact address with a previous message you trust.";
    case "M1":
      return categories.includes("sender mismatch")
        ? "The reported sender mismatch could redirect your reply. Start a new message using a saved address."
        : g.detail || g.indexes.length
          ? "SPF checks the sending server. DKIM checks the signature. DMARC checks alignment with the visible sender. A pass alone cannot authorize a request."
          : "No authentication results were supplied. The trust score cannot establish who sent this message.";
    case "M2":
      return categories.includes("lookalike")
        ? "The domain contains a reported lookalike. Open the service from a bookmark and compare the spelling character by character."
        : categories.includes("domain age")
          ? "The scan flagged domain age. Check the domain against an independent source before following a link. Age alone cannot establish fraud."
          : g.indexes.length
            ? "Compare the reported domains with the organization's published address."
            : "No domain findings were supplied. The address alone cannot establish registration age or reputation.";
    case "M3":
      return categories.includes("urgency")
        ? "The wording creates deadline pressure. Check the actual deadline in the official account before responding."
        : categories.includes("content")
          ? "The wording was flagged. Confirm the stated consequences independently before taking action."
          : g.indexes.length
            ? "Review the language finding in context before acting."
            : "No language findings were supplied. The subject alone cannot establish the intent of the message.";
    case "M4":
      return categories.includes("bec / finance")
        ? "Confirm payment instructions by calling a previously verified number before changing bank details."
        : categories.includes("sensitive data")
          ? "Confirm the recipient and use the organization's secure portal for identity documents."
          : g.detail || g.indexes.length
            ? recommendation(e)
            : "No requested action or decision was supplied. Verify sensitive requests independently.";
    case "M5":
      return "Compare the SHA-256 below with the individual JSON download. A match confirms the same snapshot, not the sender's identity.";
    default:
      return g.hint;
  }
}
