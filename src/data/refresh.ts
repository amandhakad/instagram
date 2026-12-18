import { exploreReturn, storyHome } from "./watched.ts";
import type { Router } from "hacklet/sdk/router";
import type { Actions } from "./actions.ts";
import { elapsed, metric } from "./metrics.ts";

const RESUME_MS = 5 * 60_000;
export const REPLACE_MS = 2 * RESUME_MS;
type Reason = "pull" | "tab" | "resume";
interface Refresh {
  url: string;
  promise: Promise<void>;
  finish(outcome: string): void;
}

/** A new route, a new account or a timeout ends the old indicator. */
export function createRefreshes(router: Router, actions: Actions) {
  const pending = new Map<string, Refresh>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const dates = new Map<string, number>();

  function seen(url: string, at: number | null) {
    if (at === null || at <= (dates.get(url) ?? 0)) return;
    dates.delete(url);
    dates.set(url, at);
    if (dates.size > 32) dates.delete(dates.keys().next().value!);
  }

  function run(context: string, reason: Reason): Promise<void> {
    const { url, routeId, signedIn, status, stale } = router.status(context);
    const prior = pending.get(context);
    if (prior?.url === url) return prior.promise;
    prior?.finish("retired");
    const at = dates.get(url);
    const age = at === undefined ? null : Math.max(0, Date.now() - at);
    const scope = routeId ?? context;
    const fields = { scope, reason, age_s: age === null ? null : Math.round(age / 1000) };
    const writing = actions.running.getSnapshot();
    if (reason === "resume" && (context !== "primary" || router.state.active !== context || routeId !== "home" ||
        router.revealed() || router.state.overlay.length || signedIn !== true || age === null || age <= RESUME_MS ||
        writing.size || stale || status !== "ready")) {
      metric("resume", { ...fields, skipped: true, writing: !!writing.size });
      return Promise.resolve();
    }
    if (writing.has(context)) {
      actions.notice.set({ context, text: "Finish the current change before refreshing." });
      return Promise.resolve();
    }
    if (routeId === "explore") exploreReturn.clear();
    if (routeId === "home" && reason !== "resume") storyHome.clear();
    const { generation, seen: initial } = router.state.contexts[context];
    const start = performance.now();
    let resolve!: () => void;
    const promise = new Promise<void>(done => { resolve = done; });
    let loading = false;
    const off = router.subscribe(() => {
      const page = router.status(context);
      if (page.url !== url) return finish("retired");
      if (page.status === "loading" || page.stale) loading = true;
      const now = router.state.contexts[context];
      if (!loading && generation === now.generation && initial === now.seen) return;
      if (page.status === "error" || page.status === "auth") finish(page.status);
      else if (page.status === "ready" && !page.stale) finish("ready");
    });
    const timer = setTimeout(() => finish("stalled"), 12_000);
    function finish(outcome: string) {
      if (pending.get(context)?.promise !== promise) return;
      clearTimeout(timer);
      off();
      pending.delete(context);
      notify();
      metric("refresh", { ...fields, outcome, ms: elapsed(start) });
      resolve();
    }
    pending.set(context, { url, promise, finish });
    notify();
    try { router.reload(context); } catch { finish("error"); }
    return promise;
  }

  return {
    run, seen,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    busy: (context: string) => pending.has(context),
    clear() {
      for (const item of pending.values()) item.finish("retired");
      dates.clear();
    },
  };
}
