import { Study } from "./Study";
import { useEffect, useState } from "react";
import { TeamSpotlight } from "./TeamSpotlight";
import { SectionMotion } from "./SectionMotion";
import { UCSC_TEST_CASES } from "../scenarios";
import { extensionId } from "../useBridge";
export default function Project({ navigate, resources }) {
  const [type, filter] = useState("all");
  useEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <SectionMotion className="page guide project">
      {resources ? (
        <section>
          <p className="kicker">Extension resources</p>
          <h1 className="display">
            Setup and <em>guides</em>
          </h1>
        </section>
      ) : (
        <section id="problem" className="space-y-4">
          <p className="kicker">Smart India Hackathon 2026 · AICTE 26106</p>
          <h1 className="max-w-5xl display" data-enter>
            <span>
              <b data-line>About </b>
            </span>
            <span>
              <em data-line>A.E.G.I.S.</em>
            </span>
          </h1>
          <p>
            A.E.G.I.S. stands for Anti-Phishing Email Gateway &amp; Intelligence
            System. The browser extension checks your messages. This site helps
            you understand what it found.
          </p>
        </section>
      )}
      <nav className="jump" aria-label="Project sections">
        {resources ? (
          <>
            <a href="#help">Setup</a>
            <a href="#boundary">Privacy</a>
            <a href="#casestudy">Case study</a>
            <a href="#research">Validation</a>
          </>
        ) : (
          <>
            <a href="#coverage">Status</a>
            <a href="#team">Team</a>
          </>
        )}
      </nav>
      {resources ? (
        <>
          <section className="sheet space-y-4" id="help">
            <h2 data-enter>
              Connect your <em>extension.</em>
            </h2>
            <p>
              Desktop Chrome or Edge · Gmail and Outlook Web. The extension
              reads supported mail pages. Language checks run locally. Domain
              lookups contact external services and provider checks require
              separate consent.
            </p>
            <div className="flex flex-wrap gap-3 items-center">
              <a
                className="primary"
                href="https://github.com/Arpit-Agnihotri-15/ARGUS/releases/latest/download/AEGIS.zip"
              >
                Download AEGIS.zip
              </a>
              <a
                className="underline"
                href="https://github.com/Arpit-Agnihotri-15/ARGUS/blob/main/aegis-extension/manifest.json"
              >
                Review permissions
              </a>
              <a
                className="underline"
                href="https://github.com/Arpit-Agnihotri-15/ARGUS/releases"
              >
                Release history
              </a>
            </div>
            <ol className="list-decimal pl-5 space-y-3">
              <li>
                Download the official release and extract the ZIP into a folder
                you can keep.
              </li>
              <li>
                For a trusted development build, open{" "}
                <code>chrome://extensions</code> or{" "}
                <code>edge://extensions</code>, enable Developer mode and choose
                Load unpacked. Select the folder containing manifest.json.
              </li>
              <li>
                Check that the installed ID matches <code>{extensionId}</code>{" "}
                and that the build allows this site’s origin{" "}
                <code>{location.origin}</code>.
              </li>
              <li>
                Open Gmail or Outlook Web in the same browser profile. Refresh
                your mail tab and open a non-sensitive test message. Compare its
                warning and sender with the dashboard. If disconnected, check
                the browser profile, extension ID and site access, then reload
                both tabs.
              </li>
            </ol>
            <details>
              <summary>Why are some messages missing?</summary>
              <p>
                The extension supplies a limited snapshot. This tab keeps up to
                250 records. Filters and newer scans can also change which
                messages you see. Clear filters and check the original message
                in your inbox.
              </p>
            </details>
            <details>
              <summary>Why is authentication unavailable?</summary>
              <p>
                The scan did not supply a usable result for that check. Missing
                evidence counts as neither a pass nor a failure. Check the
                original message headers in your mail provider.
              </p>
            </details>
            <button className="primary" onClick={() => navigate("dashboard")}>
              Open dashboard →
            </button>
          </section>
          <section id="boundary" className="sheet space-y-3">
            <h2 data-enter="right">
              Where does your <em>data go?</em>
            </h2>
            <p>
              This page checks extension availability. The dashboard requests
              scan metadata while open in extension mode. Sender, subject,
              findings and decisions can remain in tab memory when switching
              views. Pause collection or clear tab history from the dashboard.
              The theme preference stays in browser storage.
            </p>
            <p>
              The dashboard does not send scan records to Athena. If a client
              invokes the separate Athena service, it sends questions, recent
              chat and selected evidence to Google Gemini through our server.
              Avoid including private email content. Exported files remain
              wherever you save them.
            </p>
          </section>
          <section className="sheet space-y-4" id="casestudy">
            <p className="kicker">Illustrative case study</p>
            <h2 data-enter>
              Real inbox. <em>False request.</em>
            </h2>
            <p>
              A student receives a campus notice with a sign-in link. Even if
              the mailbox is genuine, the destination could be a lookalike. Open
              the campus portal from a saved bookmark and verify the request
              with IT.
            </p>
            <p>
              Select a fictional campus scenario to see the expected response.
            </p>
            <select
              className="control"
              aria-label="Scenario type"
              value={type}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="all">All scenarios</option>
              <option value="clean">Benign examples</option>
              <option value="threat">Threat examples</option>
            </select>
            {UCSC_TEST_CASES.filter(
              (t) => type === "all" || type === t.type,
            ).map((t) => (
              <details key={t.id}>
                <summary className="cursor-pointer">{t.scenario}</summary>
                <p className="text-mint py-2">Expected {t.verdict}</p>
              </details>
            ))}
          </section>
          <section id="research" className="sheet space-y-4">
            <h2>Validation history</h2>
            <Study />
            <p>
              In one simulated lookup outage with provider DMARC passing, the 23
              phishing samples produced 2 misses in 1.43.3, 16 in 1.43.4 and 7
              in 1.43.5. False warnings among 77 legitimate samples fell from 20
              to zero in 1.43.4 and stayed there.
            </p>
            <p>
              Under normal simulated metadata all three versions missed 16 of
              23. These reused templates cannot establish real inbox accuracy.
            </p>
            <a
              className="underline"
              href="https://github.com/Arpit-Agnihotri-15/ARGUS/blob/v1.43.5/aegis-extension/VALIDATION.md"
            >
              Study design and limitations
            </a>{" "}
            ·{" "}
            <a
              className="underline"
              href="https://github.com/Arpit-Agnihotri-15/ARGUS/blob/main/README.md"
            >
              Documentation
            </a>
          </section>
        </>
      ) : (
        <>
          <section className="sheet space-y-4" id="coverage">
            <h2 data-enter>
              Available <em>today.</em>
            </h2>
            <p>
              This site connects to the extension, filters scan history and
              exports evidence. You can explore the demos without connecting.
            </p>
            <p>
              You need the extension to inspect real mail. Detection accuracy,
              speed and provider coverage still need independent testing.
            </p>
            <h2 data-enter="right" id="roadmap">
              Up <em>next.</em>
            </h2>
            <p>
              Next we plan to validate real inbox results and explain more
              header evidence.{" "}
              <a
                className="underline"
                href="https://github.com/Arpit-Agnihotri-15/ARGUS/blob/main/aegis-extension/VALIDATION.md"
              >
                Read the validation plan
              </a>
              .
            </p>
          </section>
          <TeamSpotlight />
        </>
      )}
    </SectionMotion>
  );
}
