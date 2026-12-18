import type { FeedSnapshot } from "hacklet/sdk/data";
import type { RouteStatus } from "hacklet/sdk/router";

export type ScreenPhase = "signed-out" | "error" | "empty" | "loading" | "seeded" | "content" | "refreshing" | "refresh-failed";

export function stateOf(feed: FeedSnapshot, page: RouteStatus, seeded = false, failed = false): ScreenPhase {
  if (page.status === "auth" || page.signedIn === false) return "signed-out";
  const has = feed.items.length > 0 || !!feed.window?.keys.length || feed.value !== null;
  // The route's readiness deadline can expire before a successful delivery.
  if (!failed && feed.status === "ready" && !feed.error) {
    if (has) return "content";
    if (feed.complete) return "empty";
  }
  if (failed || page.status === "error" || feed.status === "error" || feed.error) {
    return has || seeded ? "refresh-failed" : "error";
  }
  if (has) return "refreshing";
  return seeded ? "seeded" : "loading";
}

export const STALL_MS = 12_000;

// One timer per context. A header and grid may start waiting at different times.
const deadlines = new Map<string, { timer?: ReturnType<typeof setTimeout>; pending: Map<() => void, number> }>();
export function watchdog(context: string, stalled: () => void, delay = STALL_MS) {
  let entry = deadlines.get(context);
  if (!entry) {
    entry = { pending: new Map() };
    deadlines.set(context, entry);
  }
  const queue = entry;
  function schedule() {
    clearTimeout(queue.timer);
    if (!queue.pending.size) {
      deadlines.delete(context);
      return;
    }
    const next = Math.min(...queue.pending.values());
    queue.timer = setTimeout(() => {
      for (const [notify, at] of queue.pending) {
        if (at > Date.now()) continue;
        queue.pending.delete(notify);
        notify();
      }
      schedule();
    }, Math.max(0, next - Date.now()));
  }
  queue.pending.set(stalled, Date.now() + delay);
  schedule();
  return () => { if (queue.pending.delete(stalled)) schedule(); };
}
