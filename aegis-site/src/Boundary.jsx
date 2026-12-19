import React, { Component } from "react";

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error("A.E.G.I.S. View Caught Error:", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-3xl mx-auto my-12 p-6 bg-panel border border-rose/50 rounded-xl space-y-4 text-white shadow-2xl">
          <div className="flex items-center gap-3">
            <span className="text-2xl">⚠️</span>
            <div>
              <h3 className="font-bold text-lg text-rose">
                View Rendering Interrupted
              </h3>
              <p className="text-xs text-muted">
                A client runtime error was caught safely by the A.E.G.I.S. Error
                Boundary.
              </p>
            </div>
          </div>
          <div className="p-3 bg-black/50 border border-line rounded mono text-xs text-rose/90 overflow-x-auto">
            {String(
              this.state.error?.message ||
                this.state.error ||
                "Unknown runtime exception",
            )}
          </div>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                if (typeof window !== "undefined")
                  window.location.href = "/?view=home";
              }}
              className="bg-mint text-ink font-bold px-4 py-2 rounded text-xs hover:bg-mintdim transition-all cursor-pointer"
            >
              Reset to Home View →
            </button>
            <button
              onClick={() => this.setState({ hasError: false, error: null })}
              className="mono text-xs border border-line bg-panel2 px-3 py-2 rounded hover:text-white text-muted transition-colors cursor-pointer"
            >
              Retry Rendering
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
export { ErrorBoundary };
