import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

// A tab left open across deployments can reference a retired Vite chunk.
window.addEventListener("vite:preloadError", (event) => {
  if (!navigator.onLine) return;
  try {
    const key = "aegis:preload-retry";
    if (Date.now() - Number(sessionStorage.getItem(key)) < 60000) return;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});
ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

import "./analytics.css";

import "./experience.css";

import "./cinema.css";

import "./chapters.css";
