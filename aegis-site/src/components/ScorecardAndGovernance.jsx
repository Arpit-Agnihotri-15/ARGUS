import { useEffect, useState } from "react";
import { TEAM_MEMBERS } from "../team";
import { UCSC_TEST_CASES } from "../scenarios";
import { extensionId } from "../useBridge";
export default function Project({ navigate }) {
  const [type, filter] = useState("all");
  useEffect(() => {
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <div className="page space-y-8 guide project">
      <section id="problem" className="space-y-4">
        <p className="kicker">Smart India Hackathon 2026 · AICTE 26106</p>
        <h1 className="text-4xl font-semibold">About A.E.G.I.S.</h1>
        <p>
          Anti-Phishing Email Gateway &amp; Intelligence System pairs a browser
          extension with this website. The extension inspects mail. The
          dashboard helps you understand the reported decisions.
        </p>
      </section>
      <nav className="jump" aria-label="Project sections">
        <a href="#help">Setup</a>
        <a href="#boundary">Privacy</a>
        <a href="#casestudy">Case study</a>
        <a href="#coverage">Status</a>
        <a href="#team">Team</a>
      </nav>
      <section className="sheet space-y-4" id="help">
        <h2>Set up the extension</h2>
        <ol className="list-decimal pl-5 space-y-3">
          <li>
            Get the extension build from the project team. The website and
            extension are distributed separately.
          </li>
          <li>
            For a trusted development build, open{" "}
            <code>chrome://extensions</code> or <code>edge://extensions</code>,
            enable Developer mode and choose Load unpacked. Select the folder
            containing manifest.json.
          </li>
          <li>
            Check that the installed ID matches <code>{extensionId}</code> and
            that the build allows this site’s origin{" "}
            <code>{location.origin}</code>.
          </li>
          <li>
            Open Gmail or Outlook Web in the same browser profile. Inspect a
            message, then open the dashboard. If it stays disconnected, check
            the ID and allowed origin with the team.
          </li>
        </ol>
        <button className="primary" onClick={() => navigate("dashboard")}>
          Open dashboard →
        </button>
      </section>
      <section id="boundary" className="sheet space-y-3">
        <h2>Privacy and data flow</h2>
        <p>
          This page checks extension availability. The dashboard requests scan
          metadata while open in extension mode. Sender, subject, findings and
          decisions can remain in tab memory when switching views. Pause
          collection or clear tab history from the dashboard. The theme
          preference stays in browser storage.
        </p>
        <p>
          The dashboard does not send scan records to Athena. If a client
          invokes the separate Athena service, it sends questions, recent chat
          and selected evidence to Google Gemini through our server. Avoid
          including private email content. Exported files remain wherever you
          save them.
        </p>
      </section>
      <section className="sheet space-y-4" id="casestudy">
        <p className="kicker">Illustrative case study</p>
        <h2>A compromised university inbox</h2>
        <p>
          A student receives a campus notice with a sign-in link. Even if the
          mailbox is genuine, the destination could be a lookalike. Open the
          campus portal from a saved bookmark and verify the request with IT.
        </p>
        <p>
          These UCSC-themed scenarios show expected responses for discussion.
          They are not results from a live incident or a measured benchmark.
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
        {UCSC_TEST_CASES.filter((t) => type === "all" || type === t.type).map(
          (t) => (
            <details key={t.id}>
              <summary className="cursor-pointer">{t.scenario}</summary>
              <p className="text-mint py-2">Expected {t.verdict}</p>
            </details>
          ),
        )}
      </section>
      <section className="sheet space-y-4" id="coverage">
        <h2>Project status</h2>
        <p>
          Available here · Extension connection, scan history, filtering,
          evidence downloads and local demonstrations.
        </p>
        <p>
          Separate prototype · Mail inspection and enforcement require the
          extension. Accuracy, latency and provider coverage need independent
          evaluation on a documented dataset.
        </p>
        <h2 id="roadmap">Roadmap</h2>
        <p>
          Further work includes raw header analysis, infrastructure context and
          campaign correlation across users.
        </p>
      </section>
      <section id="team">
        <h2 className="text-2xl font-semibold mb-5">Project team</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {TEAM_MEMBERS.map((member) => (
            <div key={member.name} className="sheet">
              <h3 className="font-bold">{member.name}</h3>
              <p className="text-mint text-sm my-2">{member.role}</p>
              <p className="text-muted">{member.bio}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
