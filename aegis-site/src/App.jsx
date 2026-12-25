import { lazy, Suspense, useEffect, useState } from "react";
import { ErrorBoundary } from "./Boundary";
import { useBridge } from "./useBridge";
import { Navbar } from "./components/Navbar";
const Home = lazy(() =>
  import("./components/Home").then((m) => ({ default: m.Home })),
);
const Dashboard = lazy(() =>
  import("./components/SocDashboard").then((m) => ({
    default: m.SocDashboard,
  })),
);
const Project = lazy(() => import("./components/ScorecardAndGovernance"));
const Technology = lazy(() => import("./components/Technology"));
const pages = {
  home: "Home",
  architecture: "Technology",
  dashboard: "Security dashboard",
  scorecard: "About",
  resources: "Resources",
};
function route() {
  const v =
    new URLSearchParams(location.search).get("view") || location.hash.slice(1);
  if (
    v === "scorecard" &&
    ["#help", "#boundary", "#casestudy"].includes(location.hash)
  )
    return "resources";
  return Object.hasOwn(pages, v) ? v : "home";
}
export default function App() {
  const [view, set] = useState(route);
  const [demo, setDemo] = useState(false);
  const bridge = useBridge(view === "dashboard" && !demo);
  const [theme, change] = useState(() => {
    try {
      return localStorage.getItem("aegis_theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });
  useEffect(() => {
    document.documentElement.className = theme;
    try {
      localStorage.setItem("aegis_theme", theme);
    } catch {}
  }, [theme]);
  useEffect(() => {
    function back() {
      set(route());
    }
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    document.title = pages[view] + " · A.E.G.I.S.";
  }, [view]);
  function navigate(next, anchor = "") {
    if (
      next === "scorecard" &&
      ["help", "boundary", "casestudy"].includes(anchor)
    )
      next = "resources";
    history.pushState(
      null,
      "",
      location.pathname +
        (next === "home" ? "" : "?view=" + next) +
        (anchor ? "#" + anchor : ""),
    );
    set(next);
    if (!anchor) {
      document.getElementById("main").focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    } else document.getElementById(anchor)?.scrollIntoView();
  }
  return (
    <div className="min-h-screen flex flex-col text-white">
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <Navbar
        activeView={view}
        setActiveView={navigate}
        theme={theme}
        setTheme={change}
      />
      <main
        id="main"
        tabIndex={-1}
        className="flex-1 w-full max-w-full overflow-x-clip"
      >
        <ErrorBoundary key={view}>
          <Suspense
            fallback={
              <p className="page min-h-screen" role="status">
                Loading…
              </p>
            }
          >
            {view === "home" && (
              <Home
                navigate={navigate}
                status={
                  bridge.interrupted
                    ? "Connection interrupted"
                    : bridge.version &&
                        /^\d+\.\d+\.\d+$/.test(bridge.version) &&
                        bridge.version.localeCompare("1.43.5", undefined, {
                          numeric: true,
                        }) < 0
                      ? "Update available"
                      : bridge.status
                }
              />
            )}
            {view === "architecture" && <Technology />}
            {view === "dashboard" && (
              <Dashboard bridge={bridge} demo={demo} setDemo={setDemo} />
            )}
            {(view === "scorecard" || view === "resources") && (
              <Project
                key={view}
                resources={view === "resources"}
                navigate={navigate}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      </main>
      <footer className="border-t border-line">
        <div className="page text-muted flex flex-wrap gap-5 text-sm">
          <span className="mr-auto">
            A.E.G.I.S. · Smart India Hackathon 2026 · AICTE 26106
          </span>
          <button onClick={() => navigate("scorecard", "boundary")}>
            Privacy
          </button>
          <button onClick={() => navigate("scorecard", "help")}>
            Setup guide
          </button>
          <button onClick={() => navigate("scorecard", "team")}>Team</button>
        </div>
      </footer>
    </div>
  );
}
