// Imported first so the script mark includes foreground module initialization.
export const script = performance.now();
let modules: typeof import("./viewers") | null = null;
let started = false;
const listeners = new Set<() => void>();
export const viewers = {
  getSnapshot: () => modules,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

export function loadViewers() {
  if (started) return;
  started = true;
  void import("./viewers").then(result => {
    modules = result;
    for (const listener of listeners) listener();
  });
}

export function afterHome() {
  if (started) return;
  if (typeof requestIdleCallback === "function") requestIdleCallback(loadViewers, { timeout: 1500 });
  else setTimeout(loadViewers, 50);
}
