import type { Hacklet } from "hacklet/sdk";
import { feedStore } from "hacklet/sdk/data";
import type { Router } from "hacklet/sdk/router";
import { checkpointPath } from "../shared/checkpoint.ts";
import { metric } from "./metrics.ts";

const listeners = new Set<() => void>();
let context: string | null = null;
export const checkpoint = {
  getSnapshot: () => context,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

export function watchChecks(hacklet: Hacklet, router: Router, ids: readonly string[]) {
  const stops = new Map<string, () => void>();
  const change = (id: string, blocked: boolean) => {
    if (blocked ? context !== null : context !== id) return;
    context = blocked ? id : null;
    metric("checkpoint", { blocked, context: id });
    for (const notify of listeners) notify();
    // While blocked, decide() keeps the unpinned page custom. After a clear,
    // Done on a website-only route would step back or open the start URL.
    const state = router.state.contexts[id];
    if (state.pin === "auth") return;
    if (!blocked) {
      const route = router.status(id);
      if (route.url !== state.url || route.status === "unsupported" || state.page.status === "auth") return;
    }
    router.done(id);
  };
  const observe = () => {
    for (const id of ids) {
      const state = router.state.contexts[id];
      const path = () => checkpointPath(new URL(router.status(id).url || "about:blank").pathname);
      if (path()) change(id, true);
      if (stops.has(id) || !state.generation) continue;
      const store = feedStore<never, boolean>(hacklet.context(id), "checkpoint");
      const read = () => {
        const { status, value } = store.getSnapshot();
        if (status === "ready" && value !== null && (value || !path())) change(id, value);
      };
      const stop = store.subscribe(read);
      stops.set(id, () => { stop(); store.close(); });
      read();
    }
  };
  const off = router.subscribe(observe);
  observe();
  return () => { off(); for (const stop of stops.values()) stop(); };
}
