/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * Design notes (v0.2):
 * - Debounced MutationObserver: Gmail/Outlook fire dozens of DOM mutations
 *   per second while rendering. Reacting to every single one both wastes
 *   cycles and re-triggers network lookups unnecessarily. We wait for the
 *   DOM to go quiet for DEBOUNCE_MS before scanning.
 * - Multi-message scan: a threaded conversation can have several messages
 *   open at once. The old version grabbed only the first sender element on
 *   the page, which is why banners appeared inconsistently. This version
 *   scans ALL sender elements currently in the DOM.
 * - Every scanned email gets a small always-visible badge (not just
 *   flagged ones), so you don't need to open the popup to see the result.
 */

const OTP_REGEX = /\b\d{4,8}\b/;
const DEBOUNCE_MS = 400;
const isGmail = location.hostname === "mail.google.com";
const isOutlook = location.hostname.startsWith("outlook.");

// ---------- Sender extraction (client-specific, documented fragility) ----------

function extractSendersGmail() {
  // Gmail exposes the real address in a `email` attribute even though visible
  // text is just a display name. This selector can break if Google changes
  // their markup — that's the expected DOM-scraping failure mode; the Gmail
  // API is the durable fix (see lib/doh.js header comment).
  return Array.from(document.querySelectorAll("span.gD[email], span[email].gD")).map(el => ({
    email: el.getAttribute("email"),
    containerEl: el.closest(".adn, .gs, .gE") || el.parentElement,
    keyEl: el
  }));
}

function extractSendersOutlook() {
  // Outlook Web's DOM is less stable than Gmail's and does not expose a
  // dedicated email attribute the way Gmail does. This heuristic looks for
  // the sender header region in the reading pane and pulls an email-shaped
  // string out of its title/text. Treat this as a rough v0 — if your
  // Outlook build renders differently, inspect the reading pane in DevTools
  // and adjust the selector below. The durable fix here is the Microsoft
  // Graph API (OAuth), same reasoning as the Gmail API note elsewhere.
  const candidates = Array.from(
    document.querySelectorAll('[role="main"] [title*="@"], [role="main"] span[title*="@"]')
  );
  const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

  return candidates
    .map(el => {
      const match = (el.getAttribute("title") || el.textContent || "").match(emailPattern);
      if (!match) return null;
      return {
        email: match[0],
        containerEl: el.closest('[role="listitem"], [role="region"]') || el.parentElement,
        keyEl: el
      };
    })
    .filter(Boolean);
}

function extractSenders() {
  if (isGmail) return extractSendersGmail();
  if (isOutlook) return extractSendersOutlook();
  return [];
}

// ---------- Whitelist ----------

async function getContactWhitelist() {
  const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
  return new Set(contactWhitelist.map(e => e.toLowerCase()));
}

// ---------- UI ----------

const OUTCOME_COLORS = {
  SAFE_INBOX: "#1e7d4b",
  WARNING_BANNER: "#c9962c",
  QUARANTINE: "#c0392b"
};

function buildBadge(result) {
  const badge = document.createElement("span");
  badge.className = "pd-badge";
  badge.style.background = OUTCOME_COLORS[result.outcome] || "#8a93a3";
  badge.textContent = result.score;
  badge.title = `Trust score: ${result.score}/100 — ${result.breakdown.map(b => b.label).join("; ")}`;
  return badge;
}

function buildBanner(result) {
  const banner = document.createElement("div");
  banner.className = `pd-banner pd-${result.outcome.toLowerCase()}`;

  const title = {
    WARNING_BANNER: "Caution — unfamiliar sender",
    QUARANTINE: "High-risk sender flagged"
  }[result.outcome];

  const subtitle = {
    WARNING_BANNER: "This sender is new or partially unverified. Avoid clicking links unless you were expecting this email.",
    QUARANTINE: "Multiple risk signals detected. Do not click links or download attachments."
  }[result.outcome];

  banner.innerHTML = `
    <div class="pd-banner-header">
      <span class="pd-banner-title">${title}</span>
      <span class="pd-banner-score">Trust score: ${result.score}/100</span>
    </div>
    <div class="pd-banner-subtitle">${subtitle}</div>
    <ul class="pd-banner-breakdown">
      ${result.breakdown.map(b => `<li>${b.label} (${b.delta > 0 ? "+" : ""}${b.delta})</li>`).join("")}
    </ul>
  `;
  return banner;
}

// ---------- Scoring pipeline per sender element ----------

function scoreSenderAsync(senderEmail, isKnownContact) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage(
      { type: "SCORE_SENDER", payload: { senderEmail, isKnownContact } },
      response => resolve(response && response.ok ? response.result : null)
    );
  });
}

async function processSender({ email, containerEl, keyEl }) {
  if (!email || !containerEl) return;

  // Track scan state per-element (not per-container) so multiple messages
  // in the same thread each get scanned independently.
  if (keyEl.dataset.pdScanned === email) return;
  keyEl.dataset.pdScanned = email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(email.toLowerCase());

  const result = await scoreSenderAsync(email, isKnownContact);
  if (!result) return; // background didn't respond — fail silent, don't block the UI

  // Always show a compact badge so the result is visible without opening the popup
  if (!containerEl.querySelector(":scope > .pd-badge-wrap")) {
    const wrap = document.createElement("span");
    wrap.className = "pd-badge-wrap";
    wrap.appendChild(buildBadge(result));
    containerEl.prepend(wrap);
  }

  // Category B fast-pass: don't visually interrupt authenticated transactional mail
  // with a full banner — the badge above is enough.
  const bodyText = containerEl.textContent || "";
  const looksLikeOtp = OTP_REGEX.test(bodyText.slice(0, 400));
  const skipBanner = result.outcome === "SAFE_INBOX" || (result.outcome === "WARNING_BANNER" && looksLikeOtp && result.score >= 70);

  if (!skipBanner) {
    containerEl.prepend(buildBanner(result));
  }

  chrome.storage.local.set({ lastScan: { email, ...result, ts: Date.now() } });
}

async function scanAll() {
  const senders = extractSenders();
  for (const s of senders) {
    processSender(s); // fire-and-forget; each one is independent and cached in background.js
  }
}

// ---------- Debounced observer ----------

let debounceTimer = null;
const observer = new MutationObserver(() => {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(scanAll, DEBOUNCE_MS);
});
observer.observe(document.body, { childList: true, subtree: true });

scanAll();
