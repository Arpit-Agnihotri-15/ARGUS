import { useState } from "react";
import { CyberGlobe3D } from "./CyberGlobe3D";
import { ThreatDetonationChamber } from "./ThreatDetonationChamber";
import { ConfusableInspector } from "./ConfusableInspector";
export function Home({ navigate, status }) {
  const [sample, select] = useState({ index: 0, id: 0 });
  function choose(index) {
    select((old) => ({ index, id: old.id + 1 }));
    document.querySelector("#demo").focus({ preventScroll: true });
    document.querySelector("#demo").scrollIntoView();
  }
  return (
    <>
      <section className="hero">
        <div className="page hero-inner">
          <div className="intro">
            <p className="kicker">
              <i />
              Email protection for Gmail &amp; Outlook
            </p>
            <h1>
              Know what
              <br />
              to trust<span>.</span>
              <br />
              <em>Before you click.</em>
            </h1>
            <p className="lede">
              See what makes a message suspicious. A.E.G.I.S. explains the
              warning signs before you share a password, open a file or send
              money.
            </p>
            <div className="flex flex-wrap gap-3">
              <button className="primary" onClick={() => choose(0)}>
                Try a sample scan <span>↗</span>
              </button>
              <button
                className="outline-action"
                onClick={() => navigate("scorecard", "help")}
              >
                Set up extension
              </button>
            </div>
          </div>
          <CyberGlobe3D choose={choose} />
        </div>
        <div className="page hero-meta">
          <span>Extension · {status}</span>
          <span>Select a sample message on the globe ↗</span>
        </div>
      </section>
      <div className="page journey">
        <section id="demo" tabIndex={-1}>
          <ThreatDetonationChamber key={sample.id} initial={sample.index} />
        </section>
        <section className="domain-story">
          <div>
            <p className="kicker">Domain check</p>
            <h2>
              Same shape.
              <br />
              Different letter.
            </h2>
            <p className="lede">
              A Cyrillic “а” can look just like a Latin “a”. Compare the
              characters in a sample address, or try a domain of your own.
            </p>
            <button
              className="text-action"
              onClick={() => navigate("architecture")}
            >
              Explore the detection pipeline ↗
            </button>
          </div>
          <ConfusableInspector />
        </section>
        <section className="invite">
          <div>
            <p className="kicker">Security dashboard</p>
            <h2>See the story across your inbox.</h2>
          </div>
          <button className="primary" onClick={() => navigate("dashboard")}>
            Open dashboard <span>↗</span>
          </button>
        </section>
      </div>
    </>
  );
}
