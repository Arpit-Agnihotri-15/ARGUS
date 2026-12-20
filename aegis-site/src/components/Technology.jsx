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
    <div className="page guide tech">
      <p className="kicker">Technology lab</p>
      <h1>How the checks work</h1>
      <p>
        Try the examples with fictional messages. Scores here use sample rules.
        Your extension settings and real scans stay separate.
      </p>
      <nav aria-label="Technology sections" className="tools">
        {Object.entries(tools).map(([id, name], i) => (
          <button
            className="control"
            key={id}
            aria-controls={id}
            aria-pressed={tool === id}
            onClick={() => choose(id)}
          >
            <small aria-hidden="true">0{i + 1}</small> {name}
          </button>
        ))}
      </nav>
      <section hidden={tool !== "pipeline"} id="pipeline">
        <MembraneTopologyChart />
      </section>
      <InteractiveAiCharts tool={tool} />
    </div>
  );
}
