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
 * round-8 fix: top-level const/let in this file converted to var, plus a
 * window.__aegisContentScriptActive guard around the observer/message-
 * listener setup at the bottom of the file — see that section for why.
 *
 * round-9 fixes ("only two UI changes, nothing else"):
 * #11 Inbox Spam Score tag removed entirely from the Gmail list/inbox view.
 *    processListRow() still runs the same scan and still logs to the
 *    Danger/Moderate zones (used by the popup's Zones tab) — only the
 *    inline .pd-row-tag badge next to the sender is no longer added, and
 *    no placeholder/empty space is left in its place.
 * #12 The header shown inside an OPENED email no longer renders the score,
 *    verdict, or breakdown inline. Both the instant/quick pass and the
 *    full/authoritative pass now render buildInstructionHeader() instead
 *    of buildHeader() — a minimal banner pointing to the extension icon
 *    ("Click the extension icon to view the Spam Score and complete email
 *    analysis.") with only a Rescan button, no score. The scan itself,
 *    chrome.storage results, zone logging, and the QUARANTINE
 *    body-collapse overlay are all unchanged — the popup's Home/Scan tabs
 *    still show the full score, verdict, breakdown, and stats exactly as
 *    before. buildHeader()/buildRowTag() are left in place (now unused)
 *    rather than deleted, since removing them isn't necessary to make
 *    this change.
 *
 * round-10 fixes:
 * #13 Root-caused and fixed the duplicate-header / changing-score bug:
 *    Gmail's "to me ▾" details tooltip contains its own span.gD[email] for
 *    the "from:" line, and the old container-resolution logic
 *    (`el.closest(".adn, .gs, .gE") || el.parentElement`) could resolve
 *    that tooltip span to a container OTHER than the real message — a
 *    second, phantom "sender" for the same email, with its own independent
 *    (and often incomplete) scan and its own header banner. Fixed in
 *    resolveMessageContainer(): only ".adn" (or a ".gs"/".gE" match that
 *    demonstrably wraps a real message body) is accepted, no more blind
 *    el.parentElement fallback, and extractSendersGmail()/
 *    extractSendersOutlook() now dedupe by resolved container within a
 *    single pass. Only one sender entry, and therefore only one header, is
 *    ever produced per real open message.
 * #14 Banner copy updated to the exact requested text: "Click the
 *    A.E.G.I.S. extension to scan this email." (buildInstructionHeader()).
 * #15 Attachment risk detection added (extractAttachments() below, scoring
 *    in lib/linkAnalysis.js's analyzeAttachments() + lib/trustScore.js) —
 *    filenames are pulled from Gmail's download_url attribute and checked
 *    for risky/double extensions, the same heuristic already used for
 *    malicious download LINKS. This is a filename/extension check, not a
 *    scan of the attachment's actual bytes — this extension has no access
 *    to attachment content, only DOM metadata, and doesn't claim otherwise.
 */

var DEBOUNCE_MS = 400;
var isGmail = location.hostname === "mail.google.com";
var isOutlook = location.hostname.startsWith("outlook.");

var OTP_SUBJECT_REGEX = /\b(otp|one[-\s]?time\s+(password|code|pin)|verification\s+code|security\s+code|auth(entication)?\s+code|2fa\s+code|login\s+code)\b/i;
var OTP_BARE_CODE_REGEX = /\b\d{4,8}\b/;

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

// Round-10 fix (#14/#15 — duplicate header / changing score bug):
// Gmail's "to me ▾" details tooltip (from/to/date/subject/mailed-by/
// signed-by/security) contains its own span.gD[email] for the "from:"
// line. The old code resolved a container for EVERY span.gD[email] match
// via `el.closest(".adn, .gs, .gE") || el.parentElement`, with an
// unconditional fallback to el.parentElement. When the tooltip's sender
// span didn't sit inside the real message's ".adn" wrapper, that fallback
// (or a looser ".gs"/".gE" match elsewhere in the page) produced a SECOND,
// distinct container for the same email — which then got its own
// independent scan, its own header banner, and often a different score
// (since that container had no real message body to extract links/content
// from). This is exactly the "opening the dropdown reveals a second
// header and changes the score" bug reported.
//
// Fix: only ever accept the authoritative ".adn" message wrapper if one
// exists; the narrower ".gs"/".gE" fallback is only accepted when it can be
// shown to actually wrap a real message body (a details tooltip never has
// one). No more blind el.parentElement fallback. On top of that, dedupe by
// resolved container within a single extraction pass, so even if two
// spans.gD[email] both legitimately resolve to the same real container,
// only one sender entry — and therefore only one header — is produced.
function resolveMessageContainer(el) {
  const adn = el.closest(".adn");
  if (adn) return adn;
  const fallback = el.closest(".gs, .gE");
  if (fallback && findMessageBodyEl(fallback)) return fallback;
  return null;
}

// Round-10 addition: attachment risk detection. Gmail exposes each
// attachment's mimetype/filename/download-URL via a `download_url`
// attribute (a long-standing, stable Gmail DOM convention) formatted as
// "mimetype:filename:url". We only need the filename to flag risky
// extensions the same way lib/linkAnalysis.js already flags risky link
// downloads — see analyzeAttachments() in that file for the actual check.
function extractAttachments(containerEl) {
  if (!containerEl) return [];
  const seen = new Set();
  const attachments = [];
  containerEl.querySelectorAll("[download_url]").forEach(el => {
    const raw = el.getAttribute("download_url") || "";
    const parts = raw.split(":");
    const filename = parts.length >= 2 ? parts[1].trim() : "";
    if (filename && !seen.has(filename)) {
      seen.add(filename);
      attachments.push({ filename });
    }
  });
  return attachments.slice(0, 20);
}

function extractSendersGmail() {
  const seenContainers = new Set();
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => {
    const containerEl = resolveMessageContainer(el);
    if (!containerEl || seenContainers.has(containerEl)) return null;
    seenContainers.add(containerEl);

    const bodyEl = findMessageBodyEl(containerEl);
    const subjectEl = document.querySelector("h2.hP");
    const subject = subjectEl?.textContent || "";
    const bodyText = bodyEl?.textContent?.slice(0, 2000) || "";
    return {
      email: el.getAttribute("email"),
      subject,
      containerEl,
      bodyEl,
      keyEl: el,
      contentText: `${subject} ${bodyText}`,
      links: extractLinksFrom(bodyEl, containerEl),
      attachments: extractAttachments(containerEl),
      nativeSpamFlag: isGmailSpamContext(),
      isLikelyOtp: isLikelyOtpContent(subject, bodyText.slice(0, 200))
    };
  }).filter(Boolean);
}

function extractSendersOutlook() {
  const candidates = Array.from(
    document.querySelectorAll('[role="main"] [title*="@"], [role="main"] span[title*="@"]')
  );
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
  const seenContainers = new Set(); // round-10: same defensive dedupe as Gmail, see extractSendersGmail()

  return candidates
    .map(el => {
      const match = (el.getAttribute("title") || el.textContent || "").match(emailPattern);
      if (!match) return null;
      const containerEl = el.closest('[role="listitem"], [role="region"]') || el.parentElement;
      if (!containerEl || seenContainers.has(containerEl)) return null;
      seenContainers.add(containerEl);
      const bodyEl = containerEl?.querySelector('[role="document"], .allowTextSelection');
      const bodyText = bodyEl?.textContent?.slice(0, 2000) || "";
      return {
        email: match[0],
        subject: "",
        containerEl,
        bodyEl,
        keyEl: el,
        contentText: bodyText,
        links: extractLinksFrom(bodyEl, containerEl),
        attachments: [],
        nativeSpamFlag: isOutlookJunkContext(),
        isLikelyOtp: isLikelyOtpContent("", bodyText.slice(0, 200))
      };
    })
    .filter(Boolean);
}

function extractSenders() {
  if (isGmail) return extractSendersGmail();
  if (isOutlook) return extractSendersOutlook();
  return [];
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

var CATEGORY_LABELS = { sender: "Sender", content: "Content", links: "Links", attachments: "Attachments", platform: "Platform" };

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

var OUTCOME_COLORS = {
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
    <span class="pd-header-title">${v.title || ""}${result.provisional ? " (checking…)" : ""}</span>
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

// ---------- UI: open-email instruction banner (round-9, text updated round-10) ----------
// Requirement: the inbox Spam Score tag is removed entirely (see
// processListRow below), and the header shown inside an OPENED email no
// longer displays the score/verdict/breakdown inline — instead it's a
// minimal, neutral instruction pointing the user at the extension icon,
// where the full score and analysis still live (popup Home/Scan tabs,
// unchanged). The underlying scan itself, its storage, zone logging, and
// the quarantine overlay for high-risk mail are all untouched — this only
// changes what's rendered inline in the Gmail/Outlook page. Round-10:
// exact banner copy updated to match the requested wording, and this is
// now the ONLY header ever built inline (see resolveMessageContainer()
// above for the fix to the duplicate-banner bug).
function buildInstructionHeader(onRescan) {
  const header = document.createElement("div");
  header.className = "pd-header-bar pd-header-instruction";

  const summaryRow = document.createElement("div");
  summaryRow.className = "pd-header-summary";
  summaryRow.innerHTML = `
    <span class="pd-header-icon">🛡️</span>
    <span class="pd-header-message">Click the A.E.G.I.S. extension to scan this email.</span>
    <button class="pd-header-scan-btn" type="button">Rescan</button>
  `;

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
  const { email, subject, containerEl, bodyEl, keyEl, contentText, links, attachments, nativeSpamFlag, isLikelyOtp } = sender;
  if (!email || !containerEl) return;

  if (keyEl.dataset.pdScanned === email && !force) return; // already has a header, don't rebuild on every mutation

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  // Issue #1 fix: every explicit run of this function (button click, forced
  // rescan, popup-initiated scan) bypasses the domain-level cache so a
  // "Rescan" always does a real fresh check, not a cache replay.
  //
  // Issue #9 fix: re-samples the DOM for links/body text a few times before
  // sending the scan payload, so email analysis and URL analysis complete
  // together on the automatic pass instead of URL scanning silently coming
  // back empty because the body hadn't finished rendering yet.
  async function runFullScan() {
    keyEl.dataset.pdScanned = email;
    const fresh = await extractFreshLinksAndText({ bodyEl, containerEl, links, contentText, subject });
    const result = await scoreSenderAsync({
      senderEmail: email, isKnownContact, contentText: fresh.contentText, nativeSpamFlag,
      links: fresh.links, attachments: attachments || [], isLikelyOtp,
      forceFresh: true
    });
    if (!result) return;
    result.email = email;
    result.links = fresh.links;
    result.attachments = attachments || [];

    const newHeader = buildInstructionHeader(runFullScan);
    const current = containerEl.querySelector(":scope > .pd-header-bar");
    if (current) current.replaceWith(newHeader); else containerEl.prepend(newHeader);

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
    keyEl.dataset.pdScanned = email;
    await runFullScan();
    return;
  }

  const { autoScanEnabled } = await getSettings();
  keyEl.dataset.pdScanned = email;

  if (!autoScanEnabled) {
    const header = buildNotScannedHeader(runFullScan);
    const existing = containerEl.querySelector(":scope > .pd-header-bar");
    if (existing) existing.replaceWith(header); else containerEl.prepend(header);
    return;
  }

  const typosquat = (typeof checkTyposquat === "function") ? checkTyposquat(email.split("@")[1] || "") : { brand: null, score: 0 };
  const quick = computeQuickScore({ isKnownContact, nativeSpamFlag, typosquat, contentText });
  quick.email = email;
  const quickHeader = buildInstructionHeader(runFullScan);
  const existingHeader = containerEl.querySelector(":scope > .pd-header-bar");
  if (existingHeader) existingHeader.replaceWith(quickHeader); else containerEl.prepend(quickHeader);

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

  // Round-9: the inbox/list-view Spam Score tag is removed per updated
  // requirements — no visible badge and no placeholder space next to the
  // sender in the inbox row. The underlying scan above still runs and is
  // still logged to the Danger/Moderate zones below (used by the popup's
  // Zones tab), only the inline DOM tag is no longer added.

  await logToZone(email, subject, result);
}

async function scanAll() {
  const senders = extractSenders();
  for (const s of senders) processOpenMessage(s);

  const rows = extractInboxRows();
  for (const r of rows) processListRow(r);
}

// ---------- Messages from popup ----------
//
// Guarded against double-injection (round-8 fix, see confusables.js header
// note for the root cause): without this guard, a second injection of this
// content script into the same already-open Gmail/Outlook tab would
// register a second chrome.runtime.onMessage listener and a second
// MutationObserver, causing duplicate scans, duplicate network lookups, and
// unpredictable double responses to popup messages. The `var`-vs-`const`
// fix above stops the SyntaxError crash; this stops the followed-on
// duplicate-initialization bug that would otherwise still occur once the
// crash was fixed.
if (window.__aegisContentScriptActive) {
  console.warn("[AEGIS] Content script already active on this page — skipping duplicate initialization.");
} else {
  window.__aegisContentScriptActive = true;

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
}
