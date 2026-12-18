import { elapsed, metric } from "./data/metrics.ts";

// The first connection module starts before the renderer.
export const script = performance.now();
export function chunk<T>(part: string, fetchModule: () => Promise<T>) {
  let modules: T | false | null = null;
  let started = false;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => modules,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load() {
      if (started) return;
      started = true;
      const start = performance.now();
      const finish = (result: T | false) => {
        modules = result;
        started = !!result;
        metric("chunk", { part, ms: elapsed(start), ok: started });
        for (const listener of listeners) listener();
      };
      void fetchModule().then(finish, () => finish(false));
    },
  };
}

export const viewers = chunk("viewers", () => import("./viewers"));
export const extras = chunk("extras", () => import("./extras"));
export const loadViewers = viewers.load;

function idle(run: () => void) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 1500 });
  else setTimeout(run, 50);
}

let scheduled = false;
export function afterHome() {
  if (scheduled) return;
  scheduled = true;
  idle(() => {
    loadViewers();
    void import("./data/dispatch.ts").catch(() => {});
    idle(extras.load);
  });
}
