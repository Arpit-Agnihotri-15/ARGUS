import { InteractiveAiCharts } from "./InteractiveAiCharts";
import { MembraneTopologyChart } from "./MembraneTopologyChart";
export default function Technology() {
  return (
    <div className="page space-y-8">
      <p className="eyeline">Technology · Interactive examples</p>
      <h1 className="text-4xl font-semibold">How the checks work</h1>
      <p className="text-muted max-w-3xl">
        Explore six inspection stages and try a simplified scoring model. The
        website uses scripted scenarios and example weights. Only the dashboard
        reads extension scans.
      </p>
      <MembraneTopologyChart />
      <InteractiveAiCharts />
    </div>
  );
}
