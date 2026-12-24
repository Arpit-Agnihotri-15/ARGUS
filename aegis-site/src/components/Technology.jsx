import { SectionMotion, Signal } from "./SectionMotion";
import { useState } from "react";
import { InteractiveAiCharts } from "./InteractiveAiCharts";
import { MembraneTopologyChart } from "./MembraneTopologyChart";
const tools = {
  pipeline: "Pipeline",
  scoring: "Score a message",
  signals: "Signals",
  profiles: "Sensitivity",
};
export default function Technology() {
  const [tool, choose] = useState(() =>
    Object.hasOwn(tools, location.hash.slice(1))
      ? location.hash.slice(1)
      : "pipeline",
  );
  return (
    <SectionMotion className="page guide tech">
      <div className="tech-head">
        <div>
          <p className="kicker">Technology lab</p>
          <h1 data-enter className="display max-w-5xl">
            <span>
              <b data-line>How the checks </b>
            </span>
            <span>
              <em data-line>work.</em>
            </span>
          </h1>
        </div>
        <div className="tech-side" data-enter="right">
          <Signal active={Object.keys(tools).indexOf(tool)} />
          <p>
            Trace a fictional email, test a message or change the scoring
            threshold. The lab leaves your real scans and settings untouched.
          </p>
        </div>
      </div>
      <details className="audit-note">
        <summary>What runs in the extension?</summary>
        <p>
          <b>Implemented</b> · Local language analysis, filename checks, sender
          and link checks, optional provider authentication and domain lookups.
        </p>
        <p>
          <b>Experimental</b> · Evidence Challenge prompts. Independent
          verification is still required.
        </p>
        <p>
          <b>Simulation</b> · All four lab tools, sample scores, weights and
          sensitivity profiles.
        </p>
        <p>
          <b>Planned</b> · Expanded relay evidence and verification history.
        </p>
        <p>
          <b>Unavailable</b> · Attachment content scanning, guaranteed blocking
          and independent verification of the person behind a message.
        </p>
      </details>
      <nav aria-label="Technology sections" className="tools">
        {Object.entries(tools).map(([id, name], i) => (
          <button
            className="control"
            key={id}
            aria-controls={id}
            aria-pressed={tool === id}
            onClick={() => {
              choose(id);
              window.history.replaceState(window.history.state, "", "#" + id);
            }}
          >
            <span aria-hidden="true" className="tool-mark">
              {["⇢", "∑", "∿", "±"][i]}
            </span>{" "}
            {name}
          </button>
        ))}
      </nav>
      <section hidden={tool !== "pipeline"} id="pipeline">
        <MembraneTopologyChart />
      </section>
      <InteractiveAiCharts tool={tool} />
    </SectionMotion>
  );
}
