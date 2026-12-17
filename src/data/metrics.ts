import { scoped } from "./account.ts";
import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import type { FeedSnapshot } from "hacklet/sdk/data";
import type { TabId } from "../routes.ts";

let client: Hacklet | undefined;
let router: Router | undefined;
export const measuring = () => client !== undefined;
export const elapsed = (start = 0) => Math.max(0, Math.round(performance.now() - start));
export function metric(event: string, fields: Record<string, unknown>) {
  client?.debug(event, fields);
}

export function boot(phase: "script" | "connected" | "shell" | "ready", ms = elapsed()) {
  if (client) metric("boot", { phase, ms });
}

interface Visit {
  screen: string;
  start: number;
  shown?: number;
  data?: number;
  seeded?: boolean;
  kept?: boolean;
  logged?: boolean;
}
let visit: Visit | undefined;
const first = new Set<string>();
const updated = new Map<string, number>();
const refreshes = new Map<string, { generation: number; seen: number; loading: boolean; finish(outcome: string): void }>();

scoped(() => {
  updated.clear();
  for (const pending of refreshes.values()) pending.finish("retired");
});

function report(v: Visit) {
  if (v.logged || v.shown === undefined || v.data === undefined) return;
  v.logged = true;
  metric("open", { screen: v.screen, ms_shown: v.shown, ms_data: v.data, seeded: v.seeded });
}

/** Measure the first usable copy. An embedded Home answer can beat the response tap. */
export function visible(feed: string, snapshot: FeedSnapshot, seed = false, auxiliary = false) {
  if (!router || !visit) return;
  const kept = snapshot.status === "stale" || (snapshot.updatedAt !== null && snapshot.updatedAt < visit.start);
  const embedded = (feed === "home" || feed === "reels") && (snapshot.items[0] as { embedded?: boolean } | undefined)?.embedded;
  const source = seed ? "seed" : kept ? "kept" : embedded ? "seed" : "net";
  if (!first.has(feed)) {
    first.add(feed);
    metric("first.data", { feed, ms: elapsed(), source });
  }
  if (auxiliary || (feed === "grid" && visit.screen === "profile") ||
      (feed === "comments" && visit.screen !== "comments")) return;
  if (snapshot.updatedAt !== null) updated.set(router.state.active, snapshot.updatedAt);
  else updated.delete(router.state.active);
  if (visit.data !== undefined) return;
  visit.data = Math.max(0, Date.now() - visit.start);
  visit.seeded = source === "seed";
  visit.kept = kept;
  report(visit);
}

export function tab(to: TabId, how: "back" | "push" | "replace" | "select") {
  if (!client) return;
  const start = performance.now();
  const previous = visit;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (client) metric("tab", { to, how, ms: elapsed(start), kept: previous === visit || !!visit?.kept });
  }));
}

export function refresh(context: string | undefined, reason: "pull" | "tab" | "resume") {
  if (!router) return;
  const ctx = context ?? router.state.active;
  refreshes.get(ctx)?.finish("superseded");
  const scope = router.status(ctx).routeId ?? ctx;
  const at = updated.get(ctx);
  const age_s = at ? Math.max(0, Math.round((Date.now() - at) / 1000)) : null;
  const start = performance.now();
  const timer = setTimeout(() => finish("stalled"), 12_000);
  function finish(outcome: string) {
    clearTimeout(timer);
    refreshes.delete(ctx);
    metric("refresh", { scope, reason, age_s, ms: elapsed(start), outcome });
  }
  const { generation, seen } = router.state.contexts[ctx];
  refreshes.set(ctx, { generation, seen, loading: false, finish });
}

export function installMetrics(hacklet: Hacklet, routes: Router, script: number, connected: number) {
  if (!hacklet.limits.debugLog) return () => {};
  client = hacklet;
  router = routes;
  boot("script", script);
  boot("connected", connected);
  let seq = -1;
  const observe = () => {
    for (const [ctx, pending] of refreshes) {
      const status = routes.status(ctx);
      const { generation, seen } = routes.state.contexts[ctx];
      if (status.status === "loading" || status.stale) pending.loading = true;
      if (!pending.loading && generation === pending.generation && seen === pending.seen) continue;
      if (status.status === "error" || status.status === "auth") pending.finish(status.status);
      else if (status.status === "ready" && !status.stale) pending.finish("ready");
    }
    if (seq === routes.transition.seq) return;
    seq = routes.transition.seq;
    const screen = routes.screen();
    visit = undefined;
    if (!screen || routes.revealed() || screen.id.endsWith("-host")) return;
    const start = routes.transition.kind === "cover" ? Date.now() : routes.visit().startedAt;
    const v: Visit = { screen: screen.id, start };
    visit = v;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (visit !== v) return;
      v.shown = Math.max(0, Date.now() - v.start);
      // These routes can draw their initial controls without waiting for a feed.
      if (v.data === undefined && ["search", "media", "feed-post", "settings"].includes(v.screen)) {
        v.data = v.shown;
        v.seeded = v.screen === "media" || v.screen === "feed-post";
      }
      report(v);
    }));
  };
  const off = routes.subscribe(observe);
  observe();
  return () => {
    off();
    for (const pending of refreshes.values()) pending.finish("retired");
    updated.clear();
    first.clear();
    visit = router = client = undefined;
  };
}

/** The clock travels with a reel through alignment and the ordinary write queue. */
export function startWrite(kind: string, ctx: string) {
  if (!client) return;
  const start = performance.now();
  return {
    held: 0, navigated: false, code: "",
    finish(outcome: string) {
      metric("write", { kind, ctx, held_ms: this.held, ms: elapsed(start), outcome, code: this.code || outcome, navigated: this.navigated });
    },
  };
}
export type WriteClock = ReturnType<typeof startWrite>;

export function paging(feed: string, before: number) {
  if (!client) return;
  const start = performance.now();
  return (outcome: string, total: number) => metric("more", { feed, ms: elapsed(start), outcome, added: Math.max(0, total - before), total });
}
