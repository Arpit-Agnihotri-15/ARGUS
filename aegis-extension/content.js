/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * v0.7 — fixes from round-4 testing:
 *
 * #1 Rescan felt broken: it was replaying a cached domain result with no
 *    visible feedback. Explicit scans (header button, popup Scan tab) now
 *    always bypass the domain cache (forceFresh=true) and show a visible
 *    "Scanning…" state on the button while in flight.
 * #2 Links always showing 0: the message-body selector wasn't matching in
 *    all Gmail layouts. findMessageBodyEl() now tries several selector
 *    candidates and falls back to the whole message container if none of
 *    the narrower ones find real content.
 * #3 No inbox tags: same root cause as #2 for list rows. Sender detection
 *    now also falls back to scanning title/aria-label attributes for an
 *    email-shaped string if the primary [email] attribute isn't present.
 * #4 "Domain age unavailable" wording clarified — this is expected when a
 *    lookup genuinely can't resolve, not a fault.
 * #5 Auto-scanning the OPEN message now defaults OFF (consent-first) --
 *    list-row tagging (lighter, no body/link access) still defaults ON.
 *    A not-yet-scanned email shows a header with a Scan button; clicking
 *    it reveals an inline consent confirmation before anything is checked.
 * #6 Popup "stuck scanning": results are now also stored per-email in
 *    chrome.storage.local.scanResultsByEmail, so the popup looks up the
 *    specific email it's viewing instead of a single last-write-wins key
 *    that could be overwritten by a different message in the same thread.
 *
 * v0.8 (A.E.G.I.S. rename) — round-5 fixes:
 * #7 Domain age was wildly wrong for brand-new domains (11,000+ days shown).
 *    lib/rdap.js no longer trusts any "registration" event it finds in the
 *    RDAP response — it now confirms the response is actually a domain
 *    object whose name matches the domain queried, and sanity-checks the
 *    resulting date, before returning an age. See lib/rdap.js for details.
 * #8 Stats footer now reads "Unknown" (not "Unable to verify (lookup
 *    unavailable)") when domain age genuinely can't be determined.
 *
 * v0.9 — round-6 fixes:
 * #9 "Links scanned: 0" until the user clicked the sender's "to me ▾"
 *    dropdown. Root cause: the very first automatic scan of a just-opened
 *    email sometimes ran a beat before Gmail finished laying out the
 *    message body, so link extraction legitimately found 0 links at that
 *    moment — and the scan was then marked "done" for that DOM element, so
 *    it never ran again unless something else (like Gmail replacing the
 *    sender node when its hover-card is opened) happened to trigger a fresh
 *    scan. Fixed by having the automatic scan itself re-sample the live DOM
 *    a few times, milliseconds apart, whenever the first pass finds 0 links
 *    but the message body element exists — see extractFreshLinksAndText().
 *    This makes URL scanning complete automatically as part of opening the
 *    email, with no dropdown click or other interaction required.
 * #10 Auto-scanning the open message (email + URL analysis together)
 *    now defaults ON. v0.7 made this consent-gated/off-by-default; the
 *    updated requirement is for both to start automatically the moment an
 *    email is opened. The setting is still available in Settings for anyone
 *    who wants to go back to click-to-scan.
 *
 * v0.10 — round-7 fixes:
 * #11 Two conflicting headers on the same message (e.g. "Verified sender —
 *    100" AND "Unfamiliar links — 40" both shown, stacked, for one email).
 *    Root cause: Gmail occasionally swaps out the message's DOM subtree a
 *    moment after it first renders — most visibly when the "AI Overview"
 *    panel or smart-reply suggestions finish loading — which silently
 *    replaced our sender <span> with a fresh element carrying no
 *    "already scanned" marker. The pipeline re-ran from scratch, and because
 *    its new containerEl reference didn't match the one the first header was
 *    inserted into, `containerEl.querySelector(".pd-header-bar")` came back
 *    empty — so the new result got prepended as a *second* header instead of
 *    replacing the first one. Fixed by keying everything off a stable,
 *    content-derived message identity (getMessageKey()) instead of DOM node
 *    identity, and making header insertion idempotent (insertHeader() always
 *    removes any existing header tagged with that key anywhere in the
 *    document first) — see messageScanState/getMessageKey/insertHeader.
 *    Guarantees exactly one header per message, always showing the single
 *    latest result (sender + URL analysis together), never two at once.
 * #12 "Strengthened URL analysis": link analysis (lib/linkAnalysis.js) now
 *    also runs homograph/mixed-script detection, punycode detection, brand-
 *    impersonation-by-substring, suspicious URL structure (embedded
 *    userinfo, open-redirect params, deep subdomain chains), risky download
 *    extensions (lib/urlDeepScan.js), a threat-intelligence blacklist check,
 *    and a live HTTPS/reachability/redirect check (lib/threatIntel.js) — all
 *    feeding into the same combined score. See lib/trustScore.js for the
 *    new weights and lib/threatIntel.js for the network/permission notes.
 */

const DEBOUNCE_MS = 400;
const isGmail = location.hostname === "mail.google.com";
const isOutlook = location.hostname.startsWith("outlook.");

const OTP_SUBJECT_REGEX = /\b(otp|one[-\s]?time\s+(password|code|pin)|verification\s+code|security\s+code|auth(entication)?\s+code|2fa\s+code|login\s+code)\b/i;
const OTP_BARE_CODE_REGEX = /\b\d{4,8}\b/;

function isLikelyOtpContent(subject, snippet) {
  const text = `${subject || ""} ${snippet || ""}`;
  if (OTP_SUBJECT_REGEX.test(text)) return true;
  return OTP_BARE_CODE_REGEX.test((subject || "").slice(0, 60));
}

// ---------- Native spam-flag detection ----------

function isGmailSpamContext() {
  const inSpamFolder = location.hash.includes("#spam");
  const nearbyBanner = Array.from(document.querySelectorAll("div, span"))
    .some(el => el.textContent && el.textContent.includes("identified as spam in the past"));
  return inSpamFolder || nearbyBanner;
}

function isOutlookJunkContext() {
  return /junk|spam/i.test(location.hash) || /junk\s*email/i.test(document.title);
}

// ---------- Open-message extraction ----------

// Issue #2 fix: try several body selector candidates, in order of
// specificity, and pick the first one that actually contains real text.
// A single hardcoded selector was silently failing on some Gmail layouts.
function findMessageBodyEl(containerEl) {
  if (!containerEl) return null;
  const candidates = [
    ".a3s.aiL", ".a3s", ".ii.gt .a3s", ".ii.gt",
    '[dir="ltr"]', '[dir="auto"]'
  ];
  for (const sel of candidates) {
    const el = containerEl.querySelector(sel);
    if (el && (el.textContent || "").trim().length > 10) return el;
  }
  return containerEl.querySelector(".a3s, .ii.gt"); // last-resort, may be null
}

// Issue #2 fix: if the narrow body element yields no links, fall back to
// scanning the whole message container — better to catch extra chrome
// links than to silently miss real ones.
function extractLinksFrom(bodyEl, containerEl) {
  const fromEl = (el) => !el ? [] : Array.from(el.querySelectorAll("a[href]"))
    .map(a => ({ href: a.href, text: (a.textContent || "").trim() }))
    .filter(l => l.href && l.href.startsWith("http"))
    .slice(0, 25);

  const primary = fromEl(bodyEl);
  if (primary.length > 0) return primary;
  return fromEl(containerEl);
}

function extractSendersGmail() {
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => {
    const containerEl = el.closest(".adn, .gs, .gE") || el.parentElement;
    const bodyEl = findMessageBodyEl(containerEl);
    const subjectEl = document.querySelector("h2.hP");
    const subject = subjectEl?.textContent || "";
    const bodyText = bodyEl?.textContent?.slice(0, 2000) || "";
    const sender = {
      email: el.getAttribute("email"),
      subject,
      containerEl,
      bodyEl,
      keyEl: el,
      contentText: `${subject} ${bodyText}`,
      links: extractLinksFrom(bodyEl, containerEl),
      nativeSpamFlag: isGmailSpamContext(),
      isLikelyOtp: isLikelyOtpContent(subject, bodyText.slice(0, 200))
    };
    sender.messageKey = getMessageKey(sender);
    return sender;
  });
}

function extractSendersOutlook() {
  const candidates = Array.from(
    document.querySelectorAll('[role="main"] [title*="@"], [role="main"] span[title*="@"]')
  );
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  return candidates
    .map(el => {
      const match = (el.getAttribute("title") || el.textContent || "").match(emailPattern);
      if (!match) return null;
      const containerEl = el.closest('[role="listitem"], [role="region"]') || el.parentElement;
      const bodyEl = containerEl?.querySelector('[role="document"], .allowTextSelection');
      const bodyText = bodyEl?.textContent?.slice(0, 2000) || "";
      const sender = {
        email: match[0],
        subject: "",
        containerEl,
        bodyEl,
        keyEl: el,
        contentText: bodyText,
        links: extractLinksFrom(bodyEl, containerEl),
        nativeSpamFlag: isOutlookJunkContext(),
        isLikelyOtp: isLikelyOtpContent("", bodyText.slice(0, 200))
      };
      sender.messageKey = getMessageKey(sender);
      return sender;
    })
    .filter(Boolean);
}

function extractSenders() {
  if (isGmail) return extractSendersGmail();
  if (isOutlook) return extractSendersOutlook();
  return [];
}

// Issue #11 fix (v0.10): a stable identity for "this specific open message",
// independent of any particular DOM node. Gmail occasionally swaps out the
// message's DOM subtree after it's first rendered — most visibly when the
// "AI Overview" panel or smart-reply suggestions finish loading a moment
// after the message itself appears — which previously replaced our sender
// <span> with a fresh element that had no pdScanned marker on it. That made
// the scan pipeline treat an already-scanned message as brand new, and
// because the OLD header's containerEl reference no longer matched the new
// one, the old header was never found to be replaced — it just got a second,
// different-looking header prepended above it. Keying everything (the
// "already scanned" check, and where a header gets removed/inserted) off
// this content-derived key instead of DOM node identity means the same
// physical message is always recognized as itself, however Gmail re-renders
// it, so there is always exactly one header for it.
function getMessageKey(sender) {
  const idEl = sender.containerEl?.closest?.("[data-message-id]")
    || sender.containerEl?.querySelector?.("[data-message-id]");
  if (idEl) return `id:${idEl.getAttribute("data-message-id")}`;

  const legacyEl = sender.containerEl?.closest?.("[data-legacy-message-id]");
  if (legacyEl) return `legacy:${legacyEl.getAttribute("data-legacy-message-id")}`;

  // Fallback: email + subject + a short hash of the first ~120 chars of body
  // text. This reliably collides (correctly) for the same physical message
  // re-rendered by Gmail, while very rarely colliding across two genuinely
  // different messages from the same sender (which would need matching
  // subject AND matching opening body text too).
  const snippet = (sender.contentText || "").slice(0, 120);
  let hash = 0;
  for (let i = 0; i < snippet.length; i++) hash = (hash * 31 + snippet.charCodeAt(i)) | 0;
  return `fallback:${sender.email}::${sender.subject || ""}::${hash}`;
}

// Scan state keyed by the content-derived messageKey above, not by any DOM
// node — survives Gmail replacing the underlying elements. Cleared entries
// simply mean "scan again", which is safe/cheap since it just triggers the
// pipeline described above (cached domain/link lookups still apply).
const messageScanState = new Map(); // messageKey -> { scanned: boolean, result: object|null }

// Idempotent header insertion: removes any existing header(s) tagged with
// this messageKey anywhere in the document (not just within the current
// containerEl — the whole point is that the "current" containerEl may not
// be the one an earlier header was inserted into) before inserting the new
// one. This is what actually guarantees "exactly one header, ever" for a
// given message, regardless of which containerEl reference is in hand.
function insertHeader(containerEl, messageKey, headerEl) {
  document.querySelectorAll(".pd-header-bar[data-pd-key]").forEach(el => {
    if (el.dataset.pdKey === messageKey) el.remove();
  });
  headerEl.dataset.pdKey = messageKey;
  containerEl.prepend(headerEl);
}

function findSenderByEmail(email) {
  return extractSenders().find(s => s.email.toLowerCase() === email.toLowerCase());
}

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Issue #9 fix: re-samples the live DOM a few times, close together, when
// the first extraction pass finds 0 links but a body element exists — Gmail
// can finish painting the sender/subject chrome slightly before the message
// body (and its links) are actually laid out. This lets URL scanning finish
// as part of the automatic scan instead of silently staying at "0 links"
// until an unrelated DOM mutation (e.g. opening the sender's "to me ▾"
// hover-card) happens to trigger a rescan. Bails out immediately (no delay
// at all) if links were already found on the first pass.
async function extractFreshLinksAndText(sender) {
  let { bodyEl, containerEl, links, contentText, subject } = sender;
  const MAX_ATTEMPTS = 4;
  const WAIT_MS = 300;

  for (let attempt = 0; links.length === 0 && bodyEl && attempt < MAX_ATTEMPTS; attempt++) {
    await delay(WAIT_MS);
    const freshBodyEl = findMessageBodyEl(containerEl) || bodyEl;
    const freshLinks = extractLinksFrom(freshBodyEl, containerEl);
    if (freshLinks.length > 0) {
      bodyEl = freshBodyEl;
      links = freshLinks;
      contentText = `${subject || ""} ${(freshBodyEl?.textContent || "").slice(0, 2000)}`;
      break;
    }
    // Even with no links, later passes may have picked up more body text
    // (e.g. a slow-loading quoted section) — keep that if it grew.
    if (freshBodyEl && (freshBodyEl.textContent || "").length > (bodyEl?.textContent || "").length) {
      bodyEl = freshBodyEl;
      contentText = `${subject || ""} ${(freshBodyEl.textContent || "").slice(0, 2000)}`;
    }
  }

  return { bodyEl, links, contentText };
}

// ---------- Inbox LIST-VIEW extraction ----------
// NOTE (documented, not hidden): Gmail's list-row markup is less stable
// than the open-message view. Primary detection tries span[email]; if that
// finds nothing, a fallback scans title/aria-label attributes in the row
// for an email-shaped string, since some Gmail densities/themes render
// sender info differently. Still a best-effort guess — if tags still don't
// appear, the row markup likely needs a fresh look at your specific Gmail's
// DOM (right-click a sender name -> Inspect).
function extractInboxRowsGmail() {
  return Array.from(document.querySelectorAll("tr.zA")).map(row => {
    let senderEl = row.querySelector("span[email]");
    let email = senderEl?.getAttribute("email");

    if (!email) {
      const attrCandidates = row.querySelectorAll("[title], [aria-label], [data-hovercard-id]");
      const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
      for (const el of attrCandidates) {
        const attrVal = el.getAttribute("title") || el.getAttribute("aria-label") || el.getAttribute("data-hovercard-id") || "";
        const match = attrVal.match(emailPattern);
        if (match) { email = match[0]; senderEl = el; break; }
      }
    }
    if (!email) return null;

    const subjectEl = row.querySelector(".bog, .y6 span[id]");
    const snippet = row.textContent?.slice(0, 300) || "";
    return {
      email,
      subject: subjectEl?.textContent || "",
      rowEl: row,
      senderEl,
      keyEl: row,
      contentText: snippet,
      links: [],
      nativeSpamFlag: isGmailSpamContext(),
      isLikelyOtp: isLikelyOtpContent(subjectEl?.textContent, snippet.slice(0, 200))
    };
  }).filter(Boolean);
}

function extractInboxRows() {
  if (isGmail) return extractInboxRowsGmail();
  return [];
}

// ---------- Settings & whitelist ----------
// Issue #10 (v0.9): auto-scanning the OPEN message — email analysis *and*
// URL/link analysis together — now defaults ON, so both start the moment an
// email is opened with no click required. List-row tagging (sender +
// subject/snippet only, no body/link access) stays default ON as before.
// Anyone who prefers click-to-scan can still flip this off in Settings.
async function getSettings() {
  const { autoScanEnabled = true, autoScanListEnabled = true } =
    await chrome.storage.local.get(["autoScanEnabled", "autoScanListEnabled"]);
  return { autoScanEnabled, autoScanListEnabled };
}

async function getContactWhitelist() {
  const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
  return new Set(contactWhitelist.map(e => e.toLowerCase()));
}

async function logToZone(email, subject, result) {
  if (result.outcome !== "QUARANTINE" && result.outcome !== "WARNING_BANNER") return;
  const key = result.outcome === "QUARANTINE" ? "dangerZoneLog" : "moderateZoneLog";
  const store = await chrome.storage.local.get(key);
  const log = store[key] || [];
  const dedupeKey = `${email}|${subject}`;
  const existingIdx = log.findIndex(item => item.dedupeKey === dedupeKey);
  const entry = { dedupeKey, email, subject, score: result.score, verdict: result.verdict, ts: Date.now() };
  if (existingIdx >= 0) log[existingIdx] = entry;
  else log.unshift(entry);
  await chrome.storage.local.set({ [key]: log.slice(0, 50) });
}

// Issue #6 fix: store per-email so the popup can look up the specific
// email it's viewing instead of a single global key that any other
// message on the page (e.g. an older thread message) can overwrite.
async function storeResultForEmail(email, result) {
  const { scanResultsByEmail = {} } = await chrome.storage.local.get("scanResultsByEmail");
  scanResultsByEmail[email.toLowerCase()] = { ...result, ts: Date.now() };
  const entries = Object.entries(scanResultsByEmail);
  if (entries.length > 50) {
    entries.sort((a, b) => (a[1].ts || 0) - (b[1].ts || 0));
    for (const [k] of entries.slice(0, entries.length - 50)) delete scanResultsByEmail[k];
  }
  await chrome.storage.local.set({ scanResultsByEmail, lastScan: { email, ...result } });
}

// ---------- UI: segmented score bar ----------

function buildScoreBar(score) {
  const wrap = document.createElement("div");
  wrap.className = "pd-scorebar-wrap";
  wrap.innerHTML = `
    <svg viewBox="0 0 220 26" class="pd-scorebar" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="8" width="88" height="10" rx="5" fill="#c0392b" opacity="0.85"></rect>
      <rect x="88" y="8" width="70" height="10" fill="#c9962c" opacity="0.85"></rect>
      <rect x="158" y="8" width="62" height="10" rx="5" fill="#1e7d4b" opacity="0.85"></rect>
      <circle cx="${Math.max(4, Math.min(216, score / 100 * 220))}" cy="13" r="7" fill="#182a4e" stroke="#fff" stroke-width="2"></circle>
      <text x="${Math.max(14, Math.min(200, score / 100 * 220))}" y="6" font-size="9" fill="#23262b" text-anchor="middle" font-family="Arial">${score}</text>
    </svg>
  `;
  return wrap;
}

// ---------- UI: categorized summary + stats footer ----------

const CATEGORY_LABELS = { sender: "Sender", content: "Content", links: "Links", platform: "Platform" };

function buildSummaryRows(summary) {
  const rows = document.createElement("div");
  rows.className = "pd-summary-rows";
  Object.entries(summary || {}).forEach(([key, items]) => {
    if (!items || items.length === 0) return;
    const row = document.createElement("div");
    row.className = "pd-summary-row";
    row.innerHTML = `
      <span class="pd-summary-label">${CATEGORY_LABELS[key]}</span>
      <ul class="pd-summary-items">${items.map(i => `<li>${i.label}</li>`).join("")}</ul>
    `;
    rows.appendChild(row);
  });
  return rows;
}

function buildStatsFooter(stats) {
  if (!stats) return document.createElement("div");
  const footer = document.createElement("div");
  footer.className = "pd-stats-footer";
  const ageText = typeof stats.senderDomainAgeDays === "number"
    ? `${stats.senderDomainAgeDays}d`
    : "Unknown";
  footer.innerHTML = `
    <span>Links scanned: <strong>${stats.linksScanned}</strong></span>
    <span>Links flagged: <strong>${stats.linksFlagged}</strong></span>
    <span>Sender domain age: <strong>${ageText}</strong></span>
    <span>Risk phrases: <strong>${stats.contentPhraseCount}</strong></span>
    <span>Severity: <strong>${stats.severity}</strong></span>
  `;
  return footer;
}

// ---------- UI: full-width Gmail-style header ----------

const OUTCOME_COLORS = {
  SAFE_INBOX: "#1e7d4b",
  WARNING_BANNER: "#c9962c",
  QUARANTINE: "#c0392b"
};

function buildHeader(result, onRescan) {
  const outcomeClass = result.outcome.toLowerCase();
  const header = document.createElement("div");
  header.className = `pd-header-bar pd-header-${outcomeClass}${result.provisional ? " pd-provisional" : ""}`;

  const v = result.verdict || {};
  const summaryRow = document.createElement("div");
  summaryRow.className = "pd-header-summary";
  summaryRow.innerHTML = `
    <span class="pd-header-icon">${v.icon || ""}</span>
    <span class="pd-header-title">${v.title || ""}${result.provisional ? " (scanning…)" : ""}</span>
    <span class="pd-header-message">${v.message || ""}</span>
    <span class="pd-header-score-pill" style="background:${OUTCOME_COLORS[result.outcome] || "#8a93a3"}">${result.score}</span>
    <button class="pd-header-scan-btn" type="button">Rescan</button>
    <span class="pd-header-chevron">▾</span>
  `;

  const details = document.createElement("div");
  details.className = "pd-header-details";
  if (!result.provisional) {
    details.appendChild(buildScoreBar(result.score));
    details.appendChild(buildSummaryRows(result.summary));
    details.appendChild(buildStatsFooter(result.stats));
  } else {
    details.innerHTML = `<p class="pd-provisional-note">Preliminary check only — waiting on sender authentication and domain checks to finish.</p>`;
  }
  const expanded = result.outcome !== "SAFE_INBOX";
  details.style.display = expanded ? "block" : "none";
  summaryRow.querySelector(".pd-header-chevron").textContent = expanded ? "▴" : "▾";

  summaryRow.addEventListener("click", (e) => {
    if (e.target.closest(".pd-header-scan-btn")) return;
    const isOpen = details.style.display === "block";
    details.style.display = isOpen ? "none" : "block";
    summaryRow.querySelector(".pd-header-chevron").textContent = isOpen ? "▾" : "▴";
  });

  summaryRow.querySelector(".pd-header-scan-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const btn = e.target;
    const originalLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Scanning…";
    Promise.resolve(onRescan()).finally(() => {
      if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = originalLabel; }
    });
  });

  header.appendChild(summaryRow);
  header.appendChild(details);
  return header;
}

// Issue #5: consent-gated "not yet scanned" header shown when auto-scan is off.
function buildNotScannedHeader(onConfirmScan) {
  const header = document.createElement("div");
  header.className = "pd-header-bar pd-header-unscanned";

  const summaryRow = document.createElement("div");
  summaryRow.className = "pd-header-summary";
  summaryRow.innerHTML = `
    <span class="pd-header-icon">🔍</span>
    <span class="pd-header-title">Not yet scanned</span>
    <span class="pd-header-message">Click Scan to check this sender, its links, and content — locally, on your device.</span>
    <button class="pd-header-scan-btn pd-header-scan-btn-primary" type="button">Scan</button>
  `;

  const consent = document.createElement("div");
  consent.className = "pd-header-inline-consent";
  consent.style.display = "none";
  consent.innerHTML = `
    <p>This checks the sender's authenticity, scans links, and runs a local content check.
    No email content ever leaves your device. Continue?</p>
    <div class="pd-header-consent-actions">
      <button class="pd-header-scan-btn pd-header-scan-btn-primary pd-consent-yes" type="button">Yes, scan</button>
      <button class="pd-header-scan-btn pd-consent-cancel" type="button">Cancel</button>
    </div>
  `;

  summaryRow.querySelector(".pd-header-scan-btn").addEventListener("click", () => {
    summaryRow.style.display = "none";
    consent.style.display = "block";
  });
  consent.querySelector(".pd-consent-cancel").addEventListener("click", () => {
    consent.style.display = "none";
    summaryRow.style.display = "flex";
  });
  consent.querySelector(".pd-consent-yes").addEventListener("click", (e) => {
    const btn = e.target;
    btn.disabled = true;
    btn.textContent = "Scanning…";
    Promise.resolve(onConfirmScan());
  });

  header.appendChild(summaryRow);
  header.appendChild(consent);
  return header;
}

// ---------- UI: soft quarantine overlay ----------

function buildQuarantineOverlay(result, onReveal) {
  const overlay = document.createElement("div");
  overlay.className = "pd-quarantine-overlay";
  overlay.innerHTML = `<p class="pd-q-note">Message content is hidden because this sender was flagged high-risk. See the header above for details.</p>`;

  const actions = document.createElement("div");
  actions.className = "pd-q-actions";
  actions.innerHTML = `
    <button class="pd-q-btn pd-q-reveal">View anyway</button>
    <button class="pd-q-btn pd-q-trust">Trust this sender</button>
  `;
  actions.querySelector(".pd-q-reveal").addEventListener("click", () => onReveal(false));
  actions.querySelector(".pd-q-trust").addEventListener("click", async () => {
    const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
    if (!contactWhitelist.includes(result.email)) contactWhitelist.push(result.email);
    await chrome.storage.local.set({ contactWhitelist });
    onReveal(true);
  });
  overlay.appendChild(actions);
  return overlay;
}

// ---------- UI: inbox list-row tag ----------

function buildRowTag(outcome, score) {
  const tag = document.createElement("span");
  tag.className = `pd-row-tag pd-row-tag-${outcome.toLowerCase()}`;
  tag.style.background = OUTCOME_COLORS[outcome] || "#8a93a3";
  tag.textContent = score;
  tag.title = `Trust score: ${score}/100`;
  return tag;
}

// ---------- Scoring pipeline ----------

function scoreSenderAsync(payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: "SCORE_SENDER", payload }, response =>
      resolve(response && response.ok ? response.result : null)
    );
  });
}

async function processOpenMessage(sender, force = false) {
  const { email, subject, containerEl, bodyEl, keyEl, contentText, links, nativeSpamFlag, isLikelyOtp, messageKey } = sender;
  if (!email || !containerEl || !messageKey) return;

  // Computed unconditionally, before the "already scanned" early-return
  // below, because runFullScan() (used by every header's Rescan/Scan
  // button, including one rebuilt from cached state in the early-return
  // path) closes over isKnownContact — it must already be initialized by
  // the time any header's button can possibly invoke it, not just on the
  // code path that goes on to actually run a fresh scan this call.
  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const state = messageScanState.get(messageKey);

  if (state?.scanned && !force) {
    // Already processed this message in this session (either a real scan
    // completed, or auto-scan is off and we're waiting on the user to click
    // Scan). If its header is currently missing from the DOM (Gmail swapped
    // the subtree and didn't bring the header along), re-render the right
    // one from cached state — no new network calls either way. If a header
    // is already present, do nothing (this is what keeps a routine debounced
    // re-scan from ever producing a second banner).
    const existing = Array.from(document.querySelectorAll(".pd-header-bar[data-pd-key]"))
      .find(el => el.dataset.pdKey === messageKey);
    if (!existing) {
      if (state.result) insertHeader(containerEl, messageKey, buildHeader(state.result, runFullScan));
      else insertHeader(containerEl, messageKey, buildNotScannedHeader(runFullScan));
    }
    return;
  }

  // Issue #1 fix: every explicit run of this function (button click, forced
  // rescan, popup-initiated scan) bypasses the domain-level cache so a
  // "Rescan" always does a real fresh check, not a cache replay.
  //
  // Issue #9 fix: re-samples the DOM for links/body text a few times before
  // sending the scan payload, so email analysis and URL analysis complete
  // together on the automatic pass instead of URL scanning silently coming
  // back empty because the body hadn't finished rendering yet.
  async function runFullScan() {
    const fresh = await extractFreshLinksAndText({ bodyEl, containerEl, links, contentText, subject });
    const result = await scoreSenderAsync({
      senderEmail: email, isKnownContact, contentText: fresh.contentText, nativeSpamFlag,
      links: fresh.links, isLikelyOtp,
      forceFresh: true
    });
    if (!result) return;
    result.email = email;
    result.links = fresh.links;

    messageScanState.set(messageKey, { scanned: true, result });
    insertHeader(containerEl, messageKey, buildHeader(result, runFullScan));

    if (result.outcome === "QUARANTINE" && bodyEl && !bodyEl.dataset.pdQuarantined) {
      bodyEl.dataset.pdQuarantined = "true";
      bodyEl.style.display = "none";
      const overlay = buildQuarantineOverlay(result, () => {
        bodyEl.style.display = "";
        overlay.remove();
      });
      bodyEl.parentElement.insertBefore(overlay, bodyEl);
    }

    await logToZone(email, subject, result);
    await storeResultForEmail(email, result);
  }

  if (force) {
    messageScanState.set(messageKey, { scanned: true, result: null });
    await runFullScan();
    return;
  }

  const { autoScanEnabled } = await getSettings();

  if (!autoScanEnabled) {
    // Marked "scanned" here too (even though nothing has actually run yet)
    // purely so routine debounced mutations don't keep rebuilding this same
    // "not yet scanned" header on every pass — insertHeader() is idempotent
    // either way, this just avoids the wasted work. Clicking Scan calls
    // runFullScan() directly, which overwrites this state with the real result.
    messageScanState.set(messageKey, { scanned: true, result: null });
    insertHeader(containerEl, messageKey, buildNotScannedHeader(runFullScan));
    return;
  }

  // Mark as "scanning" immediately so a debounced re-entry into this same
  // function (e.g. from a mutation that fires a beat later) doesn't kick off
  // a second, concurrent scan for the same message — single source of truth
  // for "is this one in flight" while runFullScan() is still awaiting.
  messageScanState.set(messageKey, { scanned: true, result: null });

  const typosquat = (typeof checkTyposquat === "function") ? checkTyposquat(email.split("@")[1] || "") : { brand: null, score: 0 };
  const quick = computeQuickScore({ isKnownContact, nativeSpamFlag, typosquat, contentText });
  quick.email = email;
  insertHeader(containerEl, messageKey, buildHeader(quick, runFullScan));

  await runFullScan();
}

async function processListRow(row, force = false) {
  const { email, subject, rowEl, senderEl, keyEl, contentText, nativeSpamFlag, isLikelyOtp } = row;
  if (!email || !rowEl) return;
  if (!force) {
    if (keyEl.dataset.pdRowScanned === email) return;
    const { autoScanListEnabled } = await getSettings();
    if (!autoScanListEnabled) return;
  }
  keyEl.dataset.pdRowScanned = email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const result = await scoreSenderAsync({ senderEmail: email, isKnownContact, contentText, nativeSpamFlag, links: [], isLikelyOtp });
  if (!result) return;

  if (!rowEl.querySelector(":scope .pd-row-tag")) {
    const targetCell = senderEl?.closest("td") || rowEl.querySelector("td");
    if (targetCell) targetCell.prepend(buildRowTag(result.outcome, result.score));
  }

  await logToZone(email, subject, result);
}

async function scanAll() {
  const senders = extractSenders();
  for (const s of senders) processOpenMessage(s);

  const rows = extractInboxRows();
  for (const r of rows) processListRow(r);
}

// ---------- Messages from popup ----------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_OPEN_EMAILS") {
    sendResponse({ emails: extractSenders().map(s => s.email) });
    return;
  }
  if (message.type === "MANUAL_SCAN") {
    const target = findSenderByEmail(message.email);
    if (target) {
      processOpenMessage(target, true).then(() => sendResponse({ ok: true }));
      return true;
    }
    sendResponse({ ok: false });
  }
});

// ---------- Debounced observer ----------

let debounceTimer = null;
const observer = new MutationObserver(() => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(scanAll, DEBOUNCE_MS);
});
observer.observe(document.body, { childList: true, subtree: true });

scanAll();
