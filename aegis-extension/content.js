/**
 * Content script — runs inside Gmail / Outlook Web.
 *
 * NOTE on selectors: Gmail exposes the sender's real address in a
 * `span[email]` attribute on the "from" element even though the visible
 * text is just a display name — this is more stable than parsing visible
 * text, but Google can still change it without notice. If this breaks,
 * that's the expected failure mode DOM-scraping has vs. the Gmail API
 * (see lib/doh.js header comment) — swap this extraction for an OAuth
 * API call when you have time post-hackathon.
 */

const OTP_REGEX = /\b\d{4,8}\b/;

function extractSenderFromGmail() {
  // Gmail renders the open email's sender inside a span with an `email` attribute
  const el = document.querySelector("span.gD[email], span[email].gD");
  if (!el) return null;
  return {
    email: el.getAttribute("email"),
    name: el.getAttribute("name") || el.textContent || "",
    containerEl: el.closest(".adn, .gs, .gE") || el.parentElement
  };
}

async function getContactWhitelist() {
  const { contactWhitelist = [] } = await chrome.storage.local.get("contactWhitelist");
  return new Set(contactWhitelist.map(e => e.toLowerCase()));
}

function buildBanner(result) {
  const banner = document.createElement("div");
  banner.className = `pd-banner pd-${result.outcome.toLowerCase()}`;

  const title = {
    SAFE_INBOX: "Verified sender",
    WARNING_BANNER: "Caution — unfamiliar sender",
    QUARANTINE: "High-risk sender flagged"
  }[result.outcome];

  const subtitle = {
    SAFE_INBOX: "Authentication and domain checks passed.",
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

async function scanOpenEmail() {
  const sender = extractSenderFromGmail();
  if (!sender || !sender.email) return;

  // Avoid re-scanning/re-injecting on every DOM mutation
  if (sender.containerEl.dataset.pdScanned === sender.email) return;
  sender.containerEl.dataset.pdScanned = sender.email;

  const whitelist = await getContactWhitelist();
  const isKnownContact = whitelist.has(sender.email.toLowerCase());

  chrome.runtime.sendMessage(
    { type: "SCORE_SENDER", payload: { senderEmail: sender.email, isKnownContact } },
    (response) => {
      if (!response || !response.ok) return;
      const result = response.result;

      // Category B fast-pass: don't visually interrupt authenticated transactional mail
      const bodyText = sender.containerEl.textContent || "";
      const looksLikeOtp = OTP_REGEX.test(bodyText.slice(0, 400));
      if (result.outcome === "SAFE_INBOX" && looksLikeOtp) return;

      if (result.outcome !== "SAFE_INBOX") {
        const banner = buildBanner(result);
        sender.containerEl.prepend(banner);
      }

      // Always store the last result so the popup can show a breakdown on demand
      chrome.storage.local.set({
        lastScan: { email: sender.email, ...result, ts: Date.now() }
      });
    }
  );
}

// Gmail is a SPA — observe DOM mutations rather than relying on page load events
const observer = new MutationObserver(() => scanOpenEmail());
observer.observe(document.body, { childList: true, subtree: true });

scanOpenEmail();
