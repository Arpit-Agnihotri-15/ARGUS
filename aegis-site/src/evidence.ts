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
function finding(item: unknown, category: string) {
  const { label, delta } = row(item);
  return {
    category,
    label: field(label),
    delta: typeof delta === "number" && Number.isFinite(delta) ? delta : null,
  };
}
function normalize(value: unknown, address = "", demo = false) {
  const data = row(value),
    action = row(data.actionAssurance),
    auth = row(data.authentication),
    provider = row(data.messageAuthentication),
    stats = row(data.stats);
  const available =
    typeof provider.available === "boolean"
      ? provider.available
      : stats.messageAuthAvailable;
  function result(key: "spf" | "dkim" | "dmarc", stat: string) {
    if (available === false) return "";
    const values = [provider[key], stats[stat], auth[key]]
      .map(field)
      .filter(Boolean);
    return values.find((v) => !/^(unknown|unavailable)$/i.test(v)) || "";
  }
  const count = (n: unknown) =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;

  const actions = (Array.isArray(action.actions) ? action.actions : [])
    .slice(0, 16)
    .map(row)
    .map((item) => {
      const coverage = count(item.evidenceCoveragePercent);
      return {
        id: field(item.id),
        label: field(item.label) || field(item.id),
        decision: field(item.decision),
        reason: field(item.reason),
        impact: field(item.impact),
        coverage: coverage !== null && coverage <= 100 ? coverage : null,
        steps: Array.isArray(item.verificationSteps)
          ? item.verificationSteps.slice(0, 8).map(field).filter(Boolean)
          : [],
      };
    })
    .filter((item) => item.label || item.decision);
  const decision =
    field(action.summaryDecision) ||
    field(action.decision) ||
    (actions.length === 1 ? actions[0].decision : "");
  const primary = actions.find((item) => item.decision === decision);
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
  const identity = field(data.messageIdentityKey) || messageId;
  const policy = (value: unknown) =>
    /^(unknown|unavailable|pending|skipped)$/i.test(field(value))
      ? ""
      : field(value);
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
  // The engine also flattens summary into breakdown. Match occurrences once,
  // keeping the categorized finding authoritative when both report a value.
  const findings = Object.entries(row(data.summary)).flatMap(
    ([category, items]) =>
      Array.isArray(items)
        ? items
            .map((item) => finding(item, field(category)))
            .filter((f) => f.label)
        : [],
  );
  const unmatched = [...findings];
  let scoreConflict = false;
  if (Array.isArray(data.breakdown)) {
    for (const item of data.breakdown.slice(0, 500)) {
      const entry = finding(item, field(row(item).category) || "Uncategorized");
      if (!entry.label) continue;
      const exact = unmatched.findIndex(
        (f) => f.label === entry.label && f.delta === entry.delta,
      );
      const index =
        exact >= 0
          ? exact
          : unmatched.findIndex((f) => f.label === entry.label);
      if (index < 0) {
        findings.push(entry);
        continue;
      }
      const [match] = unmatched.splice(index, 1);
      if (match.delta === null) match.delta = entry.delta;
      else if (entry.delta !== null && match.delta !== entry.delta)
        scoreConflict = true;
    }
  }
  const findingsLimited =
    findings.length > 100 ||
    (Array.isArray(data.breakdown) && data.breakdown.length > 500);
  findings.splice(100);
  const source = demo ? "Simulation" : "Extension";
  const coverage = row(data.scanCoverage);
  const checks = (v: unknown) =>
    Array.isArray(v) ? v.slice(0, 64).map(field).filter(Boolean) : [];
  const evidence = {
    scanId: field(data.scanId),
    mailProvider: field(data.mailProvider),
    engineVersion: field(data.engineVersion),
    scanDurationMs: count(data.scanDurationMs),
    skippedChecks: checks(coverage.skipped),
    scanCoverage: {
      mode: field(coverage.mode),
      completed: checks(coverage.completed),
      unavailable: checks(coverage.unavailable),
    },
    source,
    messageId,
    timestamp,
    sender,
    subject,
    outcome,
    score,
    actions,
    action:
      primary?.label ||
      field(action.requestedAction) ||
      (actions.length ? actions.length + " requests" : ""),
    decision,
    reason: primary?.reason || field(action.reason),
    spf: result("spf", "messageSpfStatus"),
    dkim: result("dkim", "messageDkimStatus"),
    dmarc: result("dmarc", "messageDmarcStatus"),
    provider: field(provider.provider) || field(stats.messageAuthProvider),
    authSource: field(provider.source) || field(stats.messageAuthSource),
    authReason: available === false ? field(provider.reason) : "",
    domainReviewRequired: stats.domainReviewRequired === true,
    retryDomainChecks: row(data.scanCoverage).retryDomainChecks === true,
    domainPolicy: {
      spf: policy(stats.spfStatus),
      dkim: policy(stats.dkimStatus),
      dmarc: policy(stats.dmarcStatus),
    },
    knownContact:
      typeof data.isKnownContact === "boolean" ? data.isKnownContact : null,
    firstSeenDays: count(stats.senderFirstSeenDays),
    domainAgeDays: count(stats.senderDomainAgeDays ?? stats.domainAgeDays),
    linksScanned: count(stats.linksScanned),
    riskyLinks: count(stats.riskyLinks),
    languageRisk:
      stats.aiAvailable !== false &&
      typeof stats.aiProbabilityPercent === "number" &&
      stats.aiProbabilityPercent >= 0 &&
      stats.aiProbabilityPercent <= 100
        ? stats.aiProbabilityPercent
        : null,
    findings,
    scoreConflict,
    findingsLimited,
  };
  const key = JSON.stringify([
    source,
    evidence.mailProvider,
    identity ? "message" : "scan",
    identity ||
      evidence.scanId || [
        sender,
        field(data.subjectKey) || subject,
        timestamp || evidence,
      ],
  ]);
  return {
    key,
    evidence,
    history: [] as (Pick<
      typeof evidence,
      "timestamp" | "scanId" | "score" | "outcome"
    > & { findingCount: number })[],
  };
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
  // The extension also saves a timestamp-free copy of its newest indexed scan.
  if (last.evidence.sender || last.evidence.messageId) {
    const comparable = (e: Scan["evidence"]) =>
      JSON.stringify({ ...e, sender: e.sender.toLowerCase(), timestamp: "" });
    const duplicate =
      !last.evidence.timestamp &&
      [...records.values()].some(
        ({ evidence }) => comparable(evidence) === comparable(last.evidence),
      );
    if (
      !duplicate &&
      (records.get(last.key)?.evidence.timestamp ?? "") <=
        last.evidence.timestamp
    )
      records.set(last.key, last);
  }
  return [...records.values()];
}
export function changedScan(a: Scan["evidence"], b: Scan["evidence"]) {
  return Boolean(
    (a.scanId && b.scanId && a.scanId !== b.scanId) ||
    (a.timestamp && b.timestamp && a.timestamp !== b.timestamp) ||
    a.score !== b.score ||
    a.outcome !== b.outcome,
  );
}
export function merge(history: Scan[], incoming: Scan[]) {
  const map = new Map(history.map((s) => [s.key, s]));
  for (const s of incoming) {
    const previous = map.get(s.key);
    if (
      previous?.evidence.timestamp &&
      previous.evidence.timestamp > s.evidence.timestamp
    )
      continue;
    if (previous) {
      if (!changedScan(previous.evidence, s.evidence))
        map.set(s.key, { ...s, history: previous.history });
      else {
        const { timestamp, scanId, score, outcome, findings } =
          previous.evidence;
        map.set(s.key, {
          ...s,
          history: [
            {
              timestamp,
              scanId,
              score,
              outcome,
              findingCount: findings.length,
            },
            ...previous.history,
          ].slice(0, 5),
        });
      }
    } else map.set(s.key, s);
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
    "sender",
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
    "links",
  ],
  [
    "Language & intent",
    "Look for pressure to skip normal checks.",
    "urgency",
    "ai",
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
export const layerNames = stages.slice(0, 6).map((stage) => stage[0]);
export function timePosition(t: number, start: number, end: number) {
  return start === end ? 0.5 : (t - start) / (end - start);
}
export function explain(e: Scan["evidence"]) {
  const net = e.findings.reduce(
    (sum, finding) => sum + (finding.delta ?? 0),
    0,
  );
  const raw = 100 + net;
  // The released engine clamps negative totals. Keep unknown discrepancies explicit.
  const floorAdjustment =
    e.score === 0 && raw < 0 && e.engineVersion === "1.43.5" ? -raw : 0;
  const remaining =
    e.score === null
      ? null
      : Math.round((e.score - raw - floorAdjustment) * 100) / 100;
  const changes = e.findings.filter((f) => f.delta !== null && f.delta !== 0);
  const breakdown = [...new Set(changes.map((f) => f.category))].map(
    (category) => ({
      category,
      points: changes
        .filter((f) => f.category === category)
        .reduce((sum, f) => sum + (f.delta ?? 0), 0),
    }),
  );
  const status =
    e.score === null
      ? "unavailable"
      : e.scoreConflict
        ? "conflict"
        : e.findingsLimited || remaining !== 0
          ? "partial"
          : "reconciled";
  const parts = [
    "Starting score 100",
    ...breakdown.map((b) => b.category + " " + b.points),
  ];
  if (e.scoreConflict)
    parts.push(
      "Conflicting adjustments in extension data. Using categorized values.",
    );
  if (e.findingsLimited)
    parts.push("Finding limit reached. Some evidence is omitted.");
  if (floorAdjustment)
    parts.push(
      "Minimum score 0 (+" + floorAdjustment + " inferred from engine limits)",
    );
  if (remaining) parts.push("Unexplained difference " + remaining);
  parts.push(
    e.score === null ? "No score supplied" : "Final " + e.score + "/100",
  );
  return {
    status,
    net,
    remaining,
    breakdown,
    floorAdjustment,
    text: parts.join(" / "),
  };
}
export function origins(e: Scan["evidence"]) {
  if (e.source === "Simulation") return ["Fictional demonstration"];
  return [
    e.sender || e.subject
      ? "Message fields reported by extension"
      : "Message identity unavailable",
    [e.spf, e.dkim, e.dmarc].some(Boolean)
      ? "Authentication reported by " + (e.provider || "extension")
      : "Message authentication unavailable",
    e.domainAgeDays !== null || Object.values(e.domainPolicy).some(Boolean)
      ? "Domain data from public lookups"
      : "Domain records unavailable",
    e.languageRisk !== null
      ? "Language risk inferred by model"
      : "Language estimate unavailable",
  ];
}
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
  const history = [
    e.knownContact === null
      ? ""
      : e.knownContact
        ? "Known contact"
        : "Not marked as a known contact",
    e.firstSeenDays === null
      ? ""
      : "First seen " + e.firstSeenDays + " days ago",
  ]
    .filter(Boolean)
    .join(" / ");
  const domains = [
    e.domainAgeDays === null ? "" : "Domain age in days: " + e.domainAgeDays,
    e.linksScanned === null ? "" : "Links scanned: " + e.linksScanned,
    e.riskyLinks === null ? "" : "Risky links: " + e.riskyLinks,
  ]
    .filter(Boolean)
    .join(" / ");
  const details = [
    history,
    auth || (Object.values(e.domainPolicy).some(Boolean) ? "DNS only" : ""),
    domains,
    e.languageRisk === null
      ? ""
      : "Language model risk estimate: " + e.languageRisk + "%",
    action,
  ];
  const groups = stages.map(([name, hint], i) => ({
    id: i === 6 ? "Other" : "M" + i,
    name,
    hint,
    detail: details[i] || "",
    indexes: [] as number[],
  }));
  e.findings.forEach(({ category, label }, index) => {
    const explicit = /^M([0-5])\b/i.exec(category);
    const i =
      category === "platform" &&
      e.domainReviewRequired &&
      label.startsWith("Review required: high wording risk")
        ? 3
        : category === "sender" &&
            /^Sender domain (registered|is (a likely typosquat|relatively new)|embeds)/i.test(
              label,
            )
          ? 2
          : category === "platform" &&
              /^(Sender is trusted|This specific Outlook message was trusted)/.test(
                label,
              )
            ? 0
            : explicit
              ? Number(explicit[1])
              : stages.findIndex((row) =>
                  row.slice(2).includes(category.toLowerCase()),
                );
    groups[i < 0 ? 6 : i].indexes.push(index);
  });
  return groups.filter((g) => g.id !== "Other" || g.indexes.length);
}
export function recommendation(e: Scan["evidence"]) {
  const request = [e.action, ...e.actions.map((a) => a.label)].join(" ");
  if (!e.domainReviewRequired) {
    if (/payment|bank|wire|transfer/i.test(request))
      return "Pause the payment. Confirm the destination by calling a previously verified number. Leave email links and attachments unopened.";
    if (/credential|login|password/i.test(request))
      return "Leave the email link unopened. Open the service from a saved bookmark and check for an account notice.";
    if (/identity document|sensitive data/i.test(request))
      return "Confirm the document request with the organization using a known contact before sharing personal information.";
    if (/executable|attachment/i.test(request))
      return "Keep the file closed. A filename check cannot determine the file contents. Request an independent review.";
  }
  if (e.outcome === "QUARANTINE" || /block|deny|denied/i.test(e.decision))
    return "Leave links and attachments unopened. Ask your security team to review the message.";
  if (e.domainReviewRequired)
    return "High-risk wording coincided with incomplete domain checks. Verify the request through a known channel before acting.";
  if (e.outcome === "WARNING_BANNER" || /verify/i.test(e.decision))
    return "Pause before acting. Confirm the request through a contact method you already trust.";
  if (e.decision === "UNKNOWN")
    return "The extension could not assess this request. Confirm it independently before acting.";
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
function record({ evidence: e, history = [] }: Scan) {
  return {
    schema: "aegis.scan.v2",
    ...e,
    scoreExplanation: explain(e),
    evidenceSources: origins(e),
    previousScans: history.map(({ scanId, timestamp, score, outcome }) => ({
      scanId,
      timestamp,
      score,
      outcome,
    })),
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
      return g.detail || g.indexes.length
        ? "Compare the sender history with a previous conversation before relying on familiarity."
        : "No sender history was supplied. Compare this exact address with a previous message you trust.";
    case "M1":
      if ([e.spf, e.dkim, e.dmarc].some((v) => /^(fail|softfail)$/i.test(v)))
        return "A provider check failed. Verify the sender through a known channel before acting on this message.";
      if ([e.spf, e.dkim, e.dmarc].every((v) => /^pass$/i.test(v)))
        return "All three checks passed for this message. Verify sensitive requests separately, even from an authenticated account.";
      if (!e.spf && !e.dkim && !e.dmarc)
        return "No message-level results were supplied. Domain policies cannot confirm whether this email passed.";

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
          : g.detail || g.indexes.length
            ? "Compare the reported domains with the organization's published address."
            : "No domain findings were supplied. The address alone cannot establish registration age or reputation.";
    case "M3":
      return categories.includes("urgency")
        ? "The wording creates deadline pressure. Check the actual deadline in the official account before responding."
        : categories.includes("content")
          ? "The wording was flagged. Confirm the stated consequences independently before taking action."
          : g.detail || g.indexes.length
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
