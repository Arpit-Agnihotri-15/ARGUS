/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * v0.6 — addresses issues #1, #3, #4, #5, #6 from testing feedback:
 *
 * #1 OTP fast-lane: subject/body is checked for OTP-style phrasing BEFORE
 *    scoring. If matched, the background pipeline skips RDAP entirely
 *    (see background.js) so time-sensitive codes resolve in a fraction of
 *    the normal wait.
 * #3 Always-populated stats: every scan now shows link/content/sender stats
 *    even when nothing was flagged — see the "stats footer" in the header.
 * #4 Full-width header: replaces the old small badge with a Gmail-style
 *    header bar (modeled on Gmail's own "why is this in spam" banner),
 *    visible on every scanned email, with an inline Rescan button and an
 *    expandable details panel — no need to open the toolbar popup for
 *    routine checks.
 * #5 Inbox list tagging: a second extraction pass scans visible inbox rows
 *    (list view, not just the open message) and adds a small colored tag
 *    per row. Only newly-visible, not-yet-tagged rows are processed, so
 *    scrolling/paginating to load older mail naturally tags the new batch
 *    without re-processing what's already tagged.
 * #6 Two-phase scoring: a synchronous, network-free "quick score" renders
 *    instantly (typosquat + content keywords only), then is replaced by
 *    the authoritative result once SPF/RDAP resolve — cuts perceived delay
 *    to near zero even though the real lookup still takes up to ~2.5s.
 *
 * Danger Zone / Moderate Zone (issue #2's chosen alternative to real Gmail
 * folders): every QUARANTINE/WARNING_BANNER result — from either the open
 * message or a list row — is logged to chrome.storage.local so the popup
 * can show a consolidated "Danger Zone" / "Moderate Zone" view without
 * requiring Gmail API OAuth.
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

function extractLinksFrom(bodyEl) {
  if (!bodyEl) return [];
  return Array.from(bodyEl.querySelectorAll("a[href]"))
    .map(a => ({ href: a.href, text: (a.textContent || "").trim() }))
    .filter(l => l.href && l.href.startsWith("http"))
    .slice(0, 25);
}

function extractSendersGmail() {
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => {
    const containerEl = el.closest(".adn, .gs, .gE") || el.parentElement;
    const bodyEl = containerEl?.querySelector(".a3s, .ii.gt");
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
      links: extractLinksFrom(bodyEl),
      nativeSpamFlag: isGmailSpamContext(),
      isLikelyOtp: isLikelyOtpContent(subject, bodyText.slice(0, 200))
    };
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
      return {
        email: match[0],
        subject: "",
        containerEl,
        bodyEl,
        keyEl: el,
        contentText: bodyText,
        links: extractLinksFrom(bodyEl),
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

// ---------- Inbox LIST-VIEW extraction (issue #5) ----------
// NOTE (documented, not hidden): Gmail's list-row markup is less stable
// than the open-message view and these class names (tr.zA, span[email])
// can change without notice — same caveat as the Outlook selector
// elsewhere in this file. Only visible rows are processed (Gmail already
// virtualizes/paginates the list), and each row is tagged once via a
// dataset flag so scrolling or clicking "load more/older" only processes
// the newly-revealed rows, not the whole inbox again.
function extractInboxRowsGmail() {
  return Array.from(document.querySelectorAll("tr.zA")).map(row => {
    const senderEl = row.querySelector("span[email]");
    if (!senderEl) return null;
    const subjectEl = row.querySelector(".bog, .y6 span[id]");
    const snippet = row.textContent?.slice(0, 300) || "";
    return {
      email: senderEl.getAttribute("email"),
      subject: subjectEl?.textContent || "",
      rowEl: row,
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

async function getSettings() {
  const { autoScanEnabled = true, autoScanListEnabled = true } = await chrome.storage.local.get(["autoScanEnabled", "autoScanListEnabled"]);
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
  footer.innerHTML = `
    <span>Links scanned: <strong>${stats.linksScanned}</strong></span>
    <span>Links flagged: <strong>${stats.linksFlagged}</strong></span>
    <span>Sender domain age: <strong>${typeof stats.senderDomainAgeDays === "number" ? stats.senderDomainAgeDays + "d" : "Unknown"}</strong></span>
    <span>Risk phrases: <strong>${stats.contentPhraseCount}</strong></span>
    <span>Severity: <strong>${stats.severity}</strong></span>
  `;
  return footer;
}

// ---------- UI: full-width Gmail-style header (issue #4) ----------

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
    onRescan();
  });

  header.appendChild(summaryRow);
  header.appendChild(details);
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

// ---------- UI: inbox list-row tag (issue #5) ----------

function buildRowTag(outcome, score) {
  const tag = document.createElement("span");
  tag.className = `pd-row-tag pd-row-tag-${outcome.toLowerCase()}`;
  tag.style.background = OUTCOME_COLORS[outcome] || "#8a93a3";
  tag.textContent = score;
  tag.title = `Trust score: ${score}/100`;
  return tag;
}

// ---------- Scoring pipeline (two-phase, issue #6) ----------

function scoreSenderAsync(payload) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ type: "SCORE_SENDER", payload }, response =>
      resolve(response && response.ok ? response.result : null)
    );
  });
}

async function processOpenMessage(sender, force = false) {
  const { email, subject, containerEl, bodyEl, keyEl, contentText, links, nativeSpamFlag, isLikelyOtp } = sender;
  if (!email || !containerEl) return;

  if (!force) {
    if (keyEl.dataset.pdScanned === email) return;
    const { autoScanEnabled } = await getSettings();
    if (!autoScanEnabled) return;
  }
  keyEl.dataset.pdScanned = email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const typosquat = (typeof checkTyposquat === "function") ? checkTyposquat(email.split("@")[1] || "") : { brand: null, score: 0 };
  const quick = computeQuickScore({ isKnownContact, nativeSpamFlag, typosquat, contentText });
  quick.email = email;

  const quickHeader = buildHeader(quick, () => rescan());
  const existingHeader = containerEl.querySelector(":scope > .pd-header-bar");
  if (existingHeader) existingHeader.replaceWith(quickHeader); else containerEl.prepend(quickHeader);

  async function rescan() {
    keyEl.dataset.pdScanned = email;
    const result = await scoreSenderAsync({ senderEmail: email, isKnownContact, contentText, nativeSpamFlag, links, isLikelyOtp });
    if (!result) return;
    result.email = email;
    result.links = links;

    const newHeader = buildHeader(result, rescan);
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
    chrome.storage.local.set({ lastScan: { email, ...result, ts: Date.now() } });
  }

  await rescan();
}

async function processListRow(row, force = false) {
  const { email, subject, rowEl, keyEl, contentText, nativeSpamFlag, isLikelyOtp } = row;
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
    const senderEl = rowEl.querySelector("span[email]");
    if (senderEl) senderEl.parentElement.prepend(buildRowTag(result.outcome, result.score));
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
