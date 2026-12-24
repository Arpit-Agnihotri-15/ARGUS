import { useState, useEffect } from "react";
import { readScans, merge } from "./evidence.ts";
export const extensionId =
  import.meta.env.VITE_EXTENSION_ID || "feblkjonnopmmcojjidcnakbpdpkmajh";
function request(type) {
  return new Promise((resolve) => {
    const runtime = window.chrome?.runtime;
    if (!runtime?.sendMessage) return resolve(null);
    const timer = setTimeout(() => resolve(null), 3000);
    try {
      runtime.sendMessage(extensionId, { type }, (response) => {
        clearTimeout(timer);
        resolve(runtime.lastError ? null : response);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}
export function useBridge(collect) {
  const [state, set] = useState({
    status: "Checking connection",
    scans: [],
    updated: null,
  });
  const [paused, pause] = useState(false);
  useEffect(() => {
    let stopped = false,
      timer;
    async function probe() {
      const ping = await request("PING");
      if (stopped) return;
      const linked = ping?.ok === true;
      const response =
        linked && collect && !paused ? await request("GET_TELEMETRY") : null;
      if (stopped) return;
      const data = response?.ok === true && response.telemetry;
      const valid = Boolean(
        data &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        ["lastScan", "scanResultsByEmail"].some(
          (k) =>
            Object.hasOwn(data, k) &&
            (data[k] === null ||
              (typeof data[k] === "object" && !Array.isArray(data[k]))),
        ),
      );
      const incoming = valid ? readScans(data) : [];
      const now = new Date();
      set((old) => ({
        ...old,
        version: linked ? ping.version : "",
        interrupted: !linked && Boolean(old.version || old.interrupted),
        status: !linked
          ? "Disconnected"
          : paused
            ? "Paused"
            : !collect
              ? "Connected"
              : valid
                ? "Connected"
                : "Telemetry unavailable",
        ...(valid ? { scans: merge(old.scans, incoming), updated: now } : {}),
      }));
      timer = setTimeout(probe, 5000);
    }
    probe();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [collect, paused]);
  return {
    ...state,
    paused,
    pause,
    clear() {
      pause(true);
      set({ status: "Paused", scans: [], updated: null });
    },
  };
}
