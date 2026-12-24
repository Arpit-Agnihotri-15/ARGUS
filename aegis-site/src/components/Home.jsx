import { useScrollStory } from "./useScrollStory";
import { useRef, useState } from "react";
import { CyberGlobe3D } from "./CyberGlobe3D";
import { ThreatDetonationChamber } from "./ThreatDetonationChamber";
import { ConfusableInspector } from "./ConfusableInspector";
export function Home({ navigate, status }) {
  const root = useRef(null);
  useScrollStory(root);
  const [sample, select] = useState({ index: 0, id: 0 });
  function choose(index) {
    select((old) => ({ index, id: old.id + 1 }));
    document.querySelector("#demo").focus({ preventScroll: true });
    document.querySelector("#demo").scrollIntoView();
  }
  return (
    <div ref={root} className="story">
      <section className="hero">
        <div aria-hidden="true" className="streaks" />
        <div className="page hero-inner">
          <div className="intro">
            <p className="kicker">
              <i />
              Email protection for Gmail &amp; Outlook
            </p>
            <h1
              className="max-w-5xl"
              aria-label="Know what to trust. Before you click."
            >
              <span className="headline-line">
                <b>Know what</b>
              </span>
              <span className="headline-line">
                <b>
                  to trust<span>.</span>
                </b>
              </span>
              <span className="headline-line">
                <b>
                  <em>Before you click.</em>
                </b>
              </span>
            </h1>
            <p className="lede">
              See what makes a message suspicious. A.E.G.I.S. explains the
              warning signs before you share a password, open a file or send
              money.
            </p>
            <div className="hero-actions flex flex-wrap gap-3">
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
          {status === "Disconnected" ? (
            <button
              className="underline"
              onClick={() => navigate("scorecard", "help")}
            >
              Check extension connection →
            </button>
          ) : (
            <span>Extension · {status}</span>
          )}
          <span>Select a sample message on the globe ↗</span>
        </div>
      </section>
      <div className="ticker" aria-hidden="true">
        <div className="ticker-track">
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i}>
              Check the sender <i /> Trace the link <i /> Verify the request{" "}
              <i />
            </span>
          ))}
        </div>
      </div>
      <div className="page journey">
        <section id="demo" tabIndex={-1}>
          <ThreatDetonationChamber key={sample.id} initial={sample.index} />
        </section>
        <p className="reading">
          <svg aria-hidden="true" viewBox="0 0 108 56" fill="none">
            <rect
              width="108"
              height="56"
              rx="28"
              fill="currentColor"
              opacity=".14"
            />
            <path
              d="M14 28h19l8-14 11 28 10-20 6 6h26"
              stroke="currentColor"
              strokeWidth="3"
            />
          </svg>{" "}
          {"A familiar name can hide a different address. Sometimes the only clue is a single letter."
            .split(" ")
            .map((word, i) => (
              <span className="word" key={i}>
                {word}{" "}
              </span>
            ))}
        </p>
        <section className="domain-story">
          <div className="domain-copy">
            <p className="kicker">Domain check</p>
            <h2>
              Same shape.
              <br />
              <em>Different letter.</em>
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
          <div className="domain-tools">
            <div
              className="glyph-compare"
              aria-label="Latin a compared with Cyrillic a"
            >
              <div>
                <strong>a</strong>Latin · U+0061
              </div>
              <div>
                <strong>а</strong>Cyrillic · U+0430
              </div>
            </div>
            <ConfusableInspector />
          </div>
        </section>
        <section className="invite">
          <div>
            <p className="kicker">Security dashboard</p>
            <h2>
              See the patterns <em>in your inbox.</em>
            </h2>
          </div>
          <button className="primary" onClick={() => navigate("dashboard")}>
            Open dashboard <span>↗</span>
          </button>
        </section>
      </div>
    </div>
  );
}
