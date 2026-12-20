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
      <nav aria-label="Technology sections" className="tools">
        {Object.entries(tools).map(([id, name], i) => (
          <button
            className="control"
            key={id}
            aria-controls={id}
            aria-pressed={tool === id}
            onClick={() => choose(id)}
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
