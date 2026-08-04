# Zero-Trust Client-Side Phishing Defense — Prototype

## v0.5 changelog — link scanning + verdict summary

Still the same 4 membranes — this extends Membrane 2's visual-similarity concept to link
*destinations*, not just the sender domain, and restructures every result into a
categorized, human-readable summary instead of one flat bullet list.

**New: `lib/linkAnalysis.js`** — per email, checks every extracted link for:
- IP-literal URLs (`http://185.23.44.1/...`) — legitimate mail essentially never does this
- Known URL shorteners (bit.ly, tinyurl, etc.) that hide the real destination
- Anchor-text mismatch — link text names one domain, `href` goes somewhere else (a strong
  phishing tell, previously completely unchecked)
- Link-domain typosquat (reuses the existing Levenshtein/homoglyph check)
- Link-domain age via RDAP, capped to 5 unique domains per email so a newsletter with many
  links to the same domain only costs one lookup, cached separately from sender-domain lookups
  (`linkAge:` key namespace) so the two never collide.

Combined link risk is capped at −50 so an ordinary newsletter with lots of routine links
doesn't get penalized just for link volume — verified in testing (see below).

**Restructured output** — `computeTrustScore()` now returns:
```js
{ score, outcome, breakdown, summary: { sender, content, links, platform }, verdict: { icon, title, message } }
```
`verdict` is a synthesized plain-English line (e.g. *"🚫 High risk — this message combines
multiple risk signals (sender, content, links) — a classic phishing pattern."*) built from
which categories actually fired — this is the sentence a non-technical user can act on without
reading the itemized list. Both the in-page banner/quarantine overlay and the popup now render
the same categorized Sender / Content / Links / Platform rows plus this verdict line.

**Tested scenarios** (see the exact test commands in the project's build history / ask me to
re-run them): a clean legit sender scores 100 with no summary items; a fake-PayPal-style email
combining an IP-literal link, a shortener, an anchor-text mismatch, and urgency language
correctly quarantines even though the typosquat sub-check alone misses the lookalike domain —
the layered signals catch what any single membrane misses; an ordinary newsletter with several
normal links stays at 100 rather than being penalized for link count alone.

## v0.4 changelog — critical scoring fix

**Bug**: v0.3's "trust by default" rebalance overcorrected — any sender that tripped none of
the three narrow technical signals (SPF explicit fail, top-10-brand typosquat, RDAP-confirmed
<30-day domain) defaulted to 100, including an email already sitting in Gmail's own Spam folder.

**Fix** — two new signals in `lib/trustScore.js`:
1. **Native spam override**: `content.js` now detects Gmail's own "identified as spam in the
   past" banner / spam-folder URL state and passes it as `nativeSpamFlag`. This hard-overrides
   the score to 5/Quarantine — we defer to the platform's own classifier rather than trying to
   out-vote it with our narrower signals.
2. **Content keyword membrane (new Membrane 4)**: subject + body text is now scanned against a
   list of common promotional-scam / social-engineering phrases ("free credits", "no purchase
   necessary", "act now", "verify your account", etc.) — each match subtracts points, capped at
   -48 total. This is what would have caught the Liner email even *without* the spam-folder
   signal, since it hits multiple phrases in that list. See `RISK_PHRASES` in `lib/trustScore.js`.

The popup also now shows extracted link domains from the email as a distinct section, so a
manual/extended scan surfaces genuinely new information instead of repeating the same gauge.

## Current formula (v0.4)

```
if isKnownContact           → 100, Safe (Membrane 0 bypass)
if nativeSpamFlag            → 5, Quarantine (hard override, no other checks run)
else:
  score = 100
  -20  if SPF explicitly fails (not null/unavailable)
  -40  if domain similarity to a known brand ≥ 82%
  -35  if RDAP-confirmed domain age < 30 days
  -12 per matched risk phrase in subject/body, capped at -48 total
  → clamp 0-100
→ 80-100 = Safe Inbox · 40-79 = Inbox + Warning · 0-39 = Quarantine
```

## DANGER folder — architecture (not yet implemented)

A content script cannot move a real Gmail message into a new folder/label — Gmail's DOM offers
no such API, and even if it did, mutating mail state from unprivileged page JS would be exactly
the kind of thing Google blocks. The only way to actually do this is the **Gmail API with an
OAuth `gmail.modify` scope**. Proposed implementation:

1. **Auth**: use `chrome.identity.getAuthToken()` in `background.js` to get an OAuth token with
   the `https://www.googleapis.com/auth/gmail.modify` scope (requires registering an OAuth
   client ID in Google Cloud Console and adding it to `manifest.json`'s `oauth2` key).
2. **Label bootstrap**: on first run, call `users.labels.create` (or check `users.labels.list`
   first) to create a `DANGER` label if it doesn't already exist, and cache its label ID.
3. **Trigger condition**: when `computeTrustScore()` returns `QUARANTINE` **and** the user has
   not clicked "View anyway"/"Trust this sender" within some grace window (e.g. immediately, or
   after a short delay to avoid moving mail out from under someone mid-read) — call
   `users.threads.modify` with `addLabelIds: [DANGER_LABEL_ID], removeLabelIds: ["INBOX"]`.
4. **Reversibility**: always keep `removeLabelIds` limited to `INBOX`, never delete — the message
   stays in "All Mail" under the DANGER label, so nothing is destroyed, only moved out of the
   inbox view. The popup's quarantine log already gives the user a way to review and restore
   anything (a "Trust this sender" action there could call `threads.modify` again with
   `addLabelIds: ["INBOX"], removeLabelIds: [DANGER_LABEL_ID]`).
5. **Why this isn't in v0.4**: OAuth setup (Cloud Console project, consent screen, scope review)
   is a real chunk of hackathon time and an external dependency you'd need to demo live — it's a
   strong Phase-4 stretch goal if you have hours left, but the soft-quarantine overlay (already
   built) is the safe fallback that needs zero external setup for your primary demo.

## How to apply the update

1. Refresh the extension card at `chrome://extensions`
2. Hard-refresh Gmail/Outlook (Ctrl+Shift+R)

## v0.3 changelog

- **Fixed false-positive scoring (Internshala issue)**: rebalanced the trust engine to
  assume trust by default and only subtract for *confirmed* negative signals. Previously,
  any lookup that returned null (RDAP timeout, ESP subdomain without its own SPF record)
  silently dragged a legitimate sender into the warning zone. See `lib/trustScore.js` header
  comment for the full explanation.
- **Soft quarantine for high-risk mail**: `QUARANTINE`-outcome messages now have their body
  collapsed behind a warning screen (`buildQuarantineOverlay` in `content.js`) instead of just
  a banner. The user must click "View anyway" or "Trust this sender" to see the content.
  **Limitation, stated plainly**: this does not move the message to a real folder/label — a
  browser extension can't do that without Gmail API OAuth write access (`gmail.modify` scope).
  That's a real Phase-2+ feature to build if you have OAuth time left; this is the honest
  client-side-only approximation for the hackathon demo.
- **Visual score bar**: banners and the quarantine overlay now render a segmented red/amber/green
  bar with a positioned marker instead of plain text.
- **Popup speedometer gauge**: the popup renders an SVG semicircle gauge with a needle instead of
  a flat number, plus a "Previous flags for this sender" history section pulled from
  `chrome.storage.local.quarantineLog`.
- **Manual Scan + consent flow**: a settings toggle (gear icon in the popup) lets you turn off
  auto-scanning. When off, nothing is checked until you press **Scan this email** and explicitly
  grant consent in the popup's confirmation panel. Consent is scoped to that one email for as
  long as it's open in the tab — there's no persistent grant stored beyond that.

## How to apply the update

1. Refresh the extension card at `chrome://extensions`
2. Hard-refresh Gmail/Outlook (Ctrl+Shift+R)

## v0.2 changelog

- **Delay in scoring**: DoH and RDAP fetches now have a 2.5s timeout each (`AbortController`).
  A slow/unresponsive lookup now fails fast to "neutral" instead of hanging the whole pipeline.
  The `MutationObserver` is also debounced (400ms) so it stops re-triggering on every micro-mutation.
- **Not working in Outlook**: added `extractSendersOutlook()` in `content.js`. This is a rougher
  heuristic than the Gmail selector — Outlook Web's DOM is less stable and doesn't expose a clean
  email attribute the way Gmail does. If it doesn't match your Outlook layout, inspect the reading
  pane in DevTools and adjust the selector — see the comment in that function.
- **Banner not visible on some emails**: the old code only grabbed the *first* sender element on
  the page (`querySelector`), which missed messages in multi-message threads. It now scans *all*
  sender elements (`querySelectorAll`) and processes each independently. Every scanned email also
  now gets a small always-visible score badge (green/amber/red circle with the number) — not just
  flagged ones — so you don't have to open the popup to check a score.

## How to apply the update

1. Click the refresh icon on your extension's card at `chrome://extensions`
2. Hard-refresh Gmail/Outlook (Ctrl+Shift+R) so the new content script re-injects

## Load the extension (2 minutes)

1. Open `chrome://extensions`
2. Toggle **Developer mode** (top right)
3. Click **Load unpacked**, select this folder
4. Open Gmail (`mail.google.com`) in a new tab and open any email

You should see nothing happen for known/first-time-but-authenticated senders,
and a colored banner appear for anything scoring below 80.

## What's implemented right now

| Membrane | File | Status |
|---|---|---|
| M0 — Local whitelist | `content.js` (`getContactWhitelist`) | Reads from `chrome.storage.local.contactWhitelist` — currently empty by default, add entries to test the bypass |
| M1 — SPF/DKIM auth | `lib/doh.js` | Checks SPF TXT record via DoH. **Does not verify DKIM alignment of the specific message** — see the file's header comment for why, and the Gmail API upgrade path |
| M2 — Visual similarity | `lib/levenshtein.js`, `lib/confusables.js` | Simplified confusables map — expand with the official UTS #39 table for full coverage |
| M3 — Domain age | `lib/rdap.js` | Uses `rdap.org` as a public bootstrap. **Will hit CORS on many registrars** — see file header for the relay upgrade path |
| Trust score engine | `lib/trustScore.js` | Weights match the pitch deck exactly |

## Phase-by-phase checklist

**Phase 1 (Hrs 0–6) — done in this scaffold, verify and tune:**
- [ ] Test `levenshtein.js` / `confusables.js` against 5–10 real lookalike domains
- [ ] Tune `TYPOSQUAT_SIMILARITY_THRESHOLD` in `trustScore.js` against false positives
- [ ] Confirm DoH calls resolve for real domains (open the extension's service worker console via `chrome://extensions` → "service worker" link)

**Phase 2 (Hrs 6–14) — extend this scaffold:**
- [ ] Verify the Gmail sender-extraction selector still matches (Gmail changes this occasionally — check `span.gD[email]` in DevTools)
- [ ] Add an Outlook Web equivalent selector in `content.js` if you want cross-client support for the demo
- [ ] Style-polish the banner in `styles/banner.css` to match your deck's palette (already seeded with matching colors)

**Phase 3 (Hrs 14–18) — testing:**
- [ ] Build your 20 legit + 20 phishing test set
- [ ] Add a simple `console.table()` logging pass in `background.js` to capture precision/recall
- [ ] Time the pipeline (add `performance.now()` around `scoreSender()`) and confirm sub-150ms

**Phase 4 (Hrs 18–24) — demo prep:**
- [ ] Register (or simulate locally with a hosts-file trick) a real lookalike test domain
- [ ] Rehearse the 6-step demo sequence from the pitch deck, using this extension + popup

## Known limitations (say these proactively to judges — see your pitch deck's "Refined Solutions" slides)

- SPF-only check, not full DKIM alignment (needs Gmail/Graph API — Phase 2+ stretch goal)
- RDAP calls may fail for some TLDs due to CORS (rdap.org bootstrap mitigates most common ones for the demo)
- Confusables map is a hackathon-scale subset, not the full Unicode table
