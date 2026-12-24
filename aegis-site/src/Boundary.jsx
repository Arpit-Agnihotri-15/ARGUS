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
        <section
          role="alert"
          className="sheet max-w-3xl mx-auto my-12 space-y-4"
        >
          <h2>This view couldn’t load</h2>
          <p>
            Check your connection and reload to get the latest version. If this
            keeps happening, try again later.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              className="primary"
              onClick={() => window.location.reload()}
            >
              Reload this view
            </button>
            <a className="control" href="/?view=home">
              Return home
            </a>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}
export { ErrorBoundary };
