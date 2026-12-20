import { InteractiveAiCharts } from "./InteractiveAiCharts";
import { MembraneTopologyChart } from "./MembraneTopologyChart";
export default function Technology() {
  return (
    <div className="page space-y-8 guide">
      <p className="kicker">Technology · Interactive examples</p>
      <h1 className="text-4xl font-semibold">How the checks work</h1>
      <p className="text-muted max-w-3xl">
        Explore six inspection stages and try a simplified scoring model. The
        website uses scripted scenarios and example weights. Only the dashboard
        reads extension scans.
      </p>
      <nav className="jump" aria-label="Technology sections">
        <a href="#pipeline">01 · Pipeline</a>
        <a href="#scoring">02 · Score a message</a>
        <a href="#signals">03 · Signals</a>
        <a href="#profiles">04 · Sensitivity</a>
      </nav>
      <section id="pipeline">
        <MembraneTopologyChart />
      </section>
      <InteractiveAiCharts />
    </div>
  );
}
