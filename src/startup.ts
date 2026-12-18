import { elapsed, metric } from "./data/metrics.ts";

// The first connection module starts before the renderer.
export const script = performance.now();
let modules: typeof import("./viewers") | false | null = null;
let started = false;
const listeners = new Set<() => void>();
export const viewers = {
  getSnapshot: () => modules,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

export function loadViewers() {
  if (started) return;
  started = true;
  const start = performance.now();
  const finish = (result: typeof modules) => {
    modules = result;
    started = !!result;
    metric("chunk", { part: "viewers", ms: elapsed(start), ok: started });
    for (const listener of listeners) listener();
  };
  void import("./viewers").then(finish, () => finish(false));
}

export function afterHome() {
  if (started) return;
  if (typeof requestIdleCallback === "function") requestIdleCallback(loadViewers, { timeout: 1500 });
  else setTimeout(loadViewers, 50);
}
