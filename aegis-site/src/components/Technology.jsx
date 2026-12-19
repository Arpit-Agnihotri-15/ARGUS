import { InteractiveAiCharts } from "./InteractiveAiCharts";
import { MembraneTopologyChart } from "./MembraneTopologyChart";
import { useState } from "react";
import { CyberGlobe3D } from "./CyberGlobe3D";
export default function Technology({ theme }) {
  const [open, toggle] = useState(false);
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
      <details onToggle={(e) => toggle(e.currentTarget.open)} className="sheet">
        <summary className="cursor-pointer">Illustrative network map</summary>
        {open && <CyberGlobe3D theme={theme} />}
      </details>
    </div>
  );
}
