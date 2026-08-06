# A.E.G.I.S. — Anti-Phishing Email Gateway & Intelligence System

## v0.8 changelog — rebrand + accuracy/scoring/UX overhaul

**Renamed:** "Zero-Trust Phishing Defense" → **A.E.G.I.S.** (Anti-Phishing Email
Gateway & Intelligence System). Manifest name/description, popup title, and the
About tab all updated.

**Domain age was wrong (new domains showing 11,000+ days)**
Root cause: `lib/rdap.js` trusted whatever "registration" event it found in
rdap.org's response without checking that the response actually described the
*queried* domain. When rdap.org can't resolve the exact domain it can still
return HTTP 200 with a different RDAP object (e.g. a stale/neighboring or
parent-registry record), which has its own — usually much older —
registration date. Fixed by verifying `ldhName`/`unicodeName` (and
`objectClassName === "domain"`) match the queried domain before trusting any
date from it, and by rejecting nonsensical dates (future-dated, unparseable).
Any of these failure modes now returns `null`, shown everywhere in the UI as
**"Unknown"** — a wrong-looking confident number is worse than an honest
"couldn't verify."

**Risk scoring no longer lets Gmail's Spam/Not-Spam status decide the outcome**
Previously `nativeSpamFlag` short-circuited the entire pipeline: score forced
to 5, outcome forced to QUARANTINE, every other membrane skipped. It's now
one signal among many with a small, fixed weight (`SCORE_WEIGHTS.NATIVE_SPAM_FLAG
= -12`, see `lib/trustScore.js`) — the final score is calculated from *all*
membranes together (SPF, DMARC, domain age, typosquat/homograph, content
heuristics, and the full link-analysis pipeline below), with the platform's
own classification carrying minimal weight rather than a veto.

**Email + URL scanning now run together automatically**
- `autoScanEnabled` now defaults to `true` in both `content.js` and
  `popup.js` — the full scan (sender authentication, domain age, content,
  *and* every link) starts the moment a message opens. No click on Gmail's
  "to me" dropdown, and no manual "Scan" button press, is required to detect
  or analyze URLs.
- All results — email-level and link-level — render in one combined
  A.E.G.I.S. header/card (`buildHeader()` in `content.js`), not split across
  separate views.
- The manual Scan button / consent flow is still available (Settings tab
  toggle, or the header's Rescan button) for anyone who prefers to trigger
  scans by hand instead.

**Deeper URL analysis** (new `lib/urlAnalysis.js` + `lib/urlLive.js`,
consumed by `lib/linkAnalysis.js`)
- Local, network-free checks per link: HTTP vs HTTPS, IP-literal hosts, URL
  shorteners (expanded list), suspicious/abuse-prone TLDs, open-redirect-style
  query parameters (`?url=`, `?redirect=`, `?next=`, …), malicious download
  extensions (`.exe`, `.scr`, `.apk`, …), and brand impersonation — including
  homoglyph/leetspeak-obfuscated brand names via the same skeleton
  normalization the typosquat checker uses (so `paypa1-secure.tk` is caught,
  not just literal `paypal-secure.tk`).
- New background-only live check (`checkUrlLive`): follows redirects for a
  capped number of links per email and reports whether the link lands on an
  insecure page or a completely different domain than it started on. This
  needs the extension to fetch arbitrary third-party origins without CORS
  restriction, which is why `manifest.json`'s `host_permissions` now includes
  broad `http`/`https` wildcards — documented here and in `lib/urlLive.js`,
  same as the existing SPF/RDAP CORS-limitation notes.
- All of it feeds into the same evidence-based score as everything else
  (new `LINK_*` weights in `lib/trustScore.js`).
- **Honesty note**, in the same spirit as this codebase's existing SPF/DKIM
  and RDAP-CORS limitation write-ups: this is a curated, explainable
  heuristic ruleset, not a live threat-intelligence feed or a trained ML
  phishing-detection model — there's no such infrastructure wired up here.
  Every flag shown states the specific reason it fired.

**Also added:** DMARC record check (`lib/doh.js`'s `checkDmarcRecord`) as a
second, independent authentication signal alongside the existing SPF check.

**Performance:** sender-level checks (SPF, DMARC, domain age) and the full
link-analysis pass (including its own domain-age and live-redirect network
calls) now run together via `Promise.all` in `background.js`'s
`scoreSender()`, instead of sequential awaits — total scan time is bounded by
the single slowest lookup, not the sum of all of them.

## v0.7 changelog — round-4 testing fixes

**#1 — Rescan button "not working"**
Root cause: it *was* running, but silently replaying a cached domain-level result with
no visible feedback, so nothing appeared to change. Fixed two ways:
- `background.js`'s `scoreSender()` now accepts `forceFresh` — every explicit scan (header
  button, popup Scan tab) sets this and bypasses the domain cache entirely, doing a real
  fresh SPF/RDAP/link check every time.
- The button itself now shows a disabled "Scanning…" state while the request is in flight,
  so there's visible confirmation something is happening.

**#2 — Links always showing 0 scanned/flagged**
Root cause: the single hardcoded body selector (`.a3s, .ii.gt`) wasn't matching in all Gmail
layouts, so link extraction silently returned empty. `findMessageBodyEl()` now tries several
selector candidates in order and picks the first one with real text content; `extractLinksFrom()`
falls back to scanning the whole message container if the narrower body element yields zero
links — better to catch a couple of extra chrome links than silently miss real ones.

**#3 — No inbox tags despite the setting being on**
Same root cause as #2, applied to list rows. `extractInboxRowsGmail()` now falls back to
scanning `title`/`aria-label`/`data-hovercard-id` attributes for an email-shaped string if
the primary `[email]` attribute isn't found, and tags are inserted into the nearest `<td>`
ancestor rather than assuming a specific parent structure. Still a best-effort guess at
Gmail's list markup — if tags still don't appear, that selector needs a look at your
Gmail's actual current DOM (right-click a sender name → Inspect, and share what you see).

**#4 — "Domain age: Unknown" reads like a fault**
Wording changed to "Unable to verify (lookup unavailable)" in both the in-page stats footer
and the popup — this is expected behavior when RDAP genuinely can't resolve, not a bug, and
now says so.

**#5 — Auto-scanning the open message now defaults OFF; About section rewritten**
- `autoScanEnabled` default flipped to `false` in both `content.js` and `popup.js`. An
  unscanned email now shows a "Not yet scanned" header with a **Scan** button. Clicking it
  reveals an inline consent confirmation ("this checks sender, links, and content locally —
  continue?") before anything is checked — matching the same consent language as the popup's
  Scan tab.
- `autoScanListEnabled` (inbox row tagging) stays default **ON** as requested — it only reads
  sender + subject/snippet, never the message body or links, so it's a lighter privacy
  footprint than the full open-message scan.
- The About tab now leads with a plain-English paragraph on what the extension actually does,
  before the technical membrane breakdown.

**#6 — Popup stuck on "Scanning…" for minutes**
Root cause: results were stored under one global `lastScan` key that gets overwritten by
*any* message being scored anywhere on the page — including older, collapsed messages in the
same thread — so the popup could end up permanently comparing against the wrong email's
result. Fixed by storing results per-email in `chrome.storage.local.scanResultsByEmail`
(capped at 50 entries), with the popup looking up the specific email it's viewing. Also added
a `chrome.storage.onChanged` listener so the popup updates live if a scan completes while it's
still open, instead of requiring a close/reopen.

**#7 — UI/UX polish**
Hover states and transitions on tabs/buttons/zone items, a gauge card background, a header
divider under the popup title, consistent primary-button styling for Scan actions, and a
subtle fade-in on tab switches.

## v0.6 changelog — issues #1, #3, #4, #5, #6 from testing round 3

**#1 — Testing without real fake/genuine mail, + OTP fast-lane**
- New `test-console.html`: open it directly in any browser (not part of the extension —
  a standalone dev tool). Lets you type/paste a sender, subject, body, and links, and run
  the real scoring pipeline against it — including live network calls — without needing to
  send yourself real phishing content through Gmail. Includes 4 presets (genuine, OTP,
  phishing, newsletter).
- OTP fast-lane: `content.js` detects OTP-style subjects/content (`isLikelyOtpContent()`)
  and flags the scan payload. `background.js` and `lib/linkAnalysis.js` then skip the RDAP
  domain-age lookup entirely for that scan (the slowest, most failure-prone call in the
  pipeline) — SPF is still checked since it's fast. See `computeTrustScore`'s `provisional`
  flag, which prevents the "unverifiable sender" penalty from firing just because RDAP was
  intentionally skipped, not because it failed.

**#2 — Danger Zone / Moderate Zone without Gmail API OAuth**
Per discussion: real Gmail folders need OAuth (`gmail.modify`) and Google's app-verification
process, which is a real timing risk for a hackathon deadline. Implemented the agreed
alternative instead — zero setup, ships today:
- Every WARNING_BANNER/QUARANTINE result (from the open message *or* an inbox list row) is
  logged to `chrome.storage.local.moderateZoneLog` / `dangerZoneLog`, deduplicated by
  sender+subject.
- The popup's new **Zones** tab shows both lists with sender, subject, score, and timestamp —
  a consolidated view without leaving the extension.

**#3 — Always-populated scan details**
`computeTrustScore()` now always returns a `stats` block (links scanned/flagged, sender
domain age, content-phrase match count, severity label) regardless of outcome — previously
a clean scan showed nothing at all. Rendered as a "Stats" row in both the in-page header and
the popup.

**#4 — Bigger in-mail header + popup navigation**
- `content.js`'s `buildHeader()` replaces the old small numeric badge with a full-width,
  Gmail-style header bar (modeled on Gmail's own "why is this in spam" banner) — visible on
  every scanned email, with an inline **Rescan** button and a click-to-expand details panel.
  Safe mail stays collapsed by default; anything flagged auto-expands.
- The popup now has a full tab bar: **Home** (current email's score) · **Zones** (Danger/
  Moderate) · **Scan** (manual scan + consent) · **Settings** · **About** · **Help** —
  replacing the old single gear-icon settings toggle.

**#5 — Inbox list tags + Zones view (best-effort implementation of the user's proposal)**
- New `extractInboxRowsGmail()` scans visible inbox rows (`tr.zA`) — the same fragility
  caveat as the Outlook selector elsewhere applies here: Gmail's list markup can change
  without notice. Each row gets a small colored score tag next to the sender name.
  Only newly-visible rows are processed (dataset-flag dedupe), so scrolling or clicking
  "load more/older" naturally tags the new batch without re-scanning everything.
- Combined with #2's Zones tab, this delivers both viewing paths requested: tags visible
  directly in the inbox list, or a consolidated Danger/Moderate view via the toolbar icon.
- A new Settings toggle ("Auto-scan inbox list") lets this be turned off independently of
  open-message scanning, since it runs the pipeline against more senders at once.

**#6 — Reduced delay + reduced over-generous scoring**
- Two-phase scoring: `computeQuickScore()` (new, in `lib/trustScore.js`) runs synchronously
  using only network-free signals (typosquat + content keywords) and renders instantly.
  The authoritative result from `computeTrustScore()` (with SPF/RDAP/link checks) replaces
  it once those resolve — perceived delay drops to near-zero even though the real lookup
  still takes up to ~2.5s.
- Accuracy: `SCORE_WEIGHTS.UNVERIFIABLE_SENDER = -10` — when both SPF and domain-age come
  back `null` (genuinely unverifiable, not confirmed-clean), a small penalty now applies
  instead of full neutrality, which is what let too many ambiguous senders sit at 95-100 in
  v0.5 testing. `RISK_PHRASES` expanded from 15 to ~30 patterns; `PROTECTED_BRAND_DOMAINS`
  expanded from ~10 to ~35 brands.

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
| M1 — SPF/DMARC auth | `lib/doh.js` | Checks SPF + DMARC TXT records via DoH. **Does not verify DKIM alignment of the specific message** — see the file's header comment for why, and the Gmail API upgrade path |
| M2 — Visual similarity | `lib/levenshtein.js`, `lib/confusables.js` | Simplified confusables map — expand with the official UTS #39 table for full coverage |
| M3 — Domain age | `lib/rdap.js` | Uses `rdap.org` as a public bootstrap, now with a response-identity check (v0.8) so a mismatched/fallback RDAP object can't produce a wrong age. **Will still hit CORS/not-found on some registrars** — returns "Unknown" in that case, see file header |
| M4 — Deep URL heuristics | `lib/urlAnalysis.js` | Local-only: HTTPS, suspicious TLDs, open-redirect params, malicious download extensions, homoglyph-aware brand impersonation |
| M5 — Live URL check | `lib/urlLive.js` | Background-only redirect-follow + final-protocol check, capped per email |
| Link aggregation | `lib/linkAnalysis.js` | Combines M2–M5 per link, plus IP-literal/shortener/anchor-mismatch checks |
| Trust score engine | `lib/trustScore.js` | Evidence-based weighted sum across every membrane above; platform spam flag is minimal-weight only |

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
- [ ] Rehearse the demo sequence using this extension + popup

## Known limitations (say these proactively, don't let someone else find them)

- SPF/DMARC-only check, not full DKIM alignment (needs Gmail/Graph API — Phase 2+ stretch goal)
- RDAP calls may fail or come back "Unknown" for some TLDs due to CORS or no match (rdap.org bootstrap mitigates most common ones)
- Confusables map is a curated subset, not the full Unicode table
- URL/link heuristics (`lib/urlAnalysis.js`) and content-phrase matching (`lib/trustScore.js`'s `RISK_PHRASES`) are rule-based, not a trained ML model or a live threat-intel/blocklist feed — there's no such backend wired up here, and every flag states its specific reason rather than an opaque score
- The live URL check (`lib/urlLive.js`) needs broad `http`/`https` host permissions to bypass CORS from the background service worker — a real privacy/permissions tradeoff worth calling out explicitly to anyone reviewing this extension
