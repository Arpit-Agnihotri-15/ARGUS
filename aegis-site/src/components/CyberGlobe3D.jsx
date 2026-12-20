import { useEffect, useRef, useState } from "react";

// Coordinates sampled from Natural Earth via world-atlas 2.0.2, in hundredths of a degree.
let map;
function land() {
  return (map ??= fetch("/earth.bin")
    .then((r) => r.arrayBuffer())
    .then((bytes) => {
      const coords = new Int16Array(bytes),
        points = [];
      for (let i = 0; i < coords.length; i += 2) {
        const a = (coords[i] * Math.PI) / 18000,
          b = (coords[i + 1] * Math.PI) / 18000;
        points.push([
          Math.sin(a) * Math.cos(b),
          Math.sin(b),
          Math.cos(a) * Math.cos(b),
        ]);
      }
      return points;
    })
    .catch(() => []));
}
export function CyberGlobe3D({ choose }) {
  const ref = useRef(null);
  const [paused, pause] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    function update() {
      pause(preference.matches);
    }
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  const angle = useRef(-0.78);
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas.getContext("2d");
    let dots = [],
      id,
      last = 0,
      visible = false,
      disposed = false;
    function paint() {
      const a = angle.current,
        cos = Math.cos(a),
        sin = Math.sin(a);
      ctx.clearRect(0, 0, 900, 900);
      ctx.fillStyle = "#a6ffc2";
      for (const [x, y, z] of dots) {
        const depth = z * cos - x * sin;
        const front = depth * 0.94 + y * 0.342;
        if (front <= 0) continue;
        const px = 450 + (x * cos + z * sin) * 439,
          py = 450 - (y * 0.94 - depth * 0.342) * 439;
        ctx.globalAlpha = 0.22 + 0.65 * front + 0.11 * y;
        ctx.fillRect(px, py, 4, 4);
      }
    }
    function tick(t) {
      if (t - last >= 40) {
        angle.current += Math.min(t - last, 60) * 0.000075;
        last = t;
        paint();
      }
      id = requestAnimationFrame(tick);
    }
    function sync() {
      cancelAnimationFrame(id);
      if (visible && !document.hidden && !paused && dots.length)
        id = requestAnimationFrame(tick);
    }
    const observer = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", sync);
    land().then((points) => {
      if (!disposed) {
        dots = points;
        paint();
        sync();
      }
    });
    return () => {
      disposed = true;
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      cancelAnimationFrame(id);
    };
  }, [paused]);
  return (
    <div
      className="atlas"
      role="group"
      aria-label="Illustrative globe with sample messages"
    >
      <div className="sphere">
        <canvas aria-hidden="true" width="900" height="900" ref={ref} />
      </div>
      <svg
        viewBox="0 0 560 560"
        className="orbits"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="280" cy="280" r="244" stroke="currentColor" opacity=".26" />
        <circle
          cx="280"
          cy="280"
          r="260"
          stroke="currentColor"
          strokeDasharray="1 7"
          strokeWidth="4"
          opacity=".35"
        />
        {[-26, 36].map((deg) => (
          <g key={deg} transform={"rotate(" + deg + " 280 280)"}>
            <path
              d="M62 222 C-100 359 238 454 496 342 Q616 293 496 223"
              stroke="currentColor"
              opacity=".6"
            />
            <circle cx="496" cy="342" r="5" fill="currentColor" />
          </g>
        ))}
      </svg>
      {["Lookalike domain", "Payment request", "Team update"].map(
        (label, i) => (
          <button
            key={label}
            className={"packet pin" + i}
            onClick={() => choose([0, 1, 3][i])}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <rect x="2" y="4" width="20" height="16" rx="4" />
              <path d="m3 6 9 7 9-7" />
            </svg>
            {label}
            <span aria-hidden="true">↗</span>
          </button>
        ),
      )}
      <button
        className="rotation"
        onClick={() => pause(!paused)}
        aria-label={paused ? "Rotate globe" : "Pause globe"}
      >
        {paused ? "▷" : "Ⅱ"}
      </button>
    </div>
  );
}
