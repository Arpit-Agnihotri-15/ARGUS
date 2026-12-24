import { useState } from "react";
export function Navbar({ activeView, setActiveView, theme, setTheme }) {
  const [open, toggle] = useState(false);
  function go(id) {
    setActiveView(id);
    toggle(false);
  }
  return (
    <header
      className="mast sticky top-0 z-50 border-b border-line bg-ink/95 backdrop-blur"
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3 flex items-center gap-3 flex-wrap">
        <button
          className="brand flex items-center gap-2 font-bold tracking-wider mr-auto"
          onClick={() => go("home")}
        >
          <img src="/mark.png" width="36" height="36" alt="" />
          A.E.G.I.S.
        </button>
        <nav
          id="site-nav"
          className={
            (open ? "flex" : "hidden") +
            " md:flex order-last md:order-none flex-col md:flex-row w-full md:w-auto gap-1"
          }
        >
          {Object.entries({
            home: "Home",
            architecture: "Technology",
            resources: "Resources",
            scorecard: "About",
            dashboard: "Dashboard",
          }).map(([id, label]) => (
            <button
              className={"control nav-link nav-" + id}
              key={id}
              aria-current={id === activeView ? "page" : undefined}
              onClick={() => go(id)}
            >
              {label}
            </button>
          ))}
        </nav>
        <button
          className="control theme-toggle"
          aria-label="Toggle theme"
          title="Toggle theme"
          onClick={() => setTheme(theme === "light" ? "dark" : "light")}
        >
          {theme === "light" ? "☾" : "☼"}
        </button>
        <button
          className="control md:hidden"
          aria-controls="site-nav"
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          Menu
        </button>
      </div>
    </header>
  );
}
