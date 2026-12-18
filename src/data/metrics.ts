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
let homeDelivery: number | undefined;
export function deliveredHome(embedded: boolean) {
  homeDelivery = performance.now();
  metric("home.delivery", { ms: elapsed(), embedded });
}
let visit: Visit | undefined;
const first = new Set<string>();
function report(v: Visit) {
  if (v.logged || v.shown === undefined || v.data === undefined) return;
  v.logged = true;
  metric("open", { screen: v.screen, ms_shown: v.shown, ms_data: v.data, seeded: v.seeded });
}

/** Measure the first usable copy. An embedded Home answer can beat the response tap. */
export function visible(feed: string, snapshot: FeedSnapshot, seed = false, auxiliary = false, replay = false) {
  if (!router || !visit) return;
  const kept = snapshot.status === "stale" || (snapshot.updatedAt !== null && snapshot.updatedAt < visit.start);
  const embedded = (feed === "home" || feed === "reels") && (snapshot.items[0] as { embedded?: boolean } | undefined)?.embedded;
  const source = replay ? "disk" : seed ? "seed" : kept ? "kept" : embedded ? "seed" : "net";
  if (!first.has(feed)) {
    first.add(feed);
    metric("first.data", { feed, ms: elapsed(), source, visit_ms: Math.max(0, Date.now() - visit.start),
      ...(feed === "home" && homeDelivery !== undefined ? { delivery_ms: elapsed(homeDelivery) } : {}) });
  }
  if (auxiliary || (feed === "grid" && visit.screen === "profile") ||
      (feed === "comments" && visit.screen !== "comments")) return;
  if (visit.data !== undefined) return;
  visit.data = Math.max(0, Date.now() - visit.start);
  visit.seeded = source === "seed";
  visit.kept = kept || replay;
  report(visit);
}

export function tab(to: TabId, how: "back" | "push" | "replace" | "select", arrived = () => true) {
  if (!client) return;
  const start = performance.now();
  const previous = visit;
  const mounted = new Set(document.querySelectorAll(".nv-stack > .stage"));
  const check = () => {
    if (!client) return;
    if (!arrived()) {
      if (elapsed(start) < 2500) requestAnimationFrame(check);
      else metric("tab", { to, how, ms: elapsed(start), kept: false, missed: true });
      return;
    }
    requestAnimationFrame(() => {
      const front = document.querySelector(".nv-stack > .stage:not([inert])");
      metric("tab", { to, how, ms: elapsed(start), kept: !!visit && (previous === visit || !!visit.kept),
        mounted: !!front && mounted.has(front), top: front?.querySelector(".screen")?.scrollTop, interrupted: !arrived() });
    });
  };
  requestAnimationFrame(check);
}

export function installMetrics(hacklet: Hacklet, routes: Router, script: number, connected: number) {
  if (!hacklet.limits.debugLog) return () => {};
  client = hacklet;
  router = routes;
  boot("script", script);
  boot("connected", connected);
  metric("restore", { saved: !!hacklet.saved?.router, context: routes.state.active, screen: routes.screen()?.id ?? "website" });
  let seq = -1;
  const observe = () => {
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
  const resume = hacklet.onResume(() => {
    if (visit) {
      visit.start = Date.now();
      metric("resume.screen", { screen: visit.screen, kept: visit.data !== undefined });
      const started = performance.now();
      const entry = visit;
      requestAnimationFrame(() => {
        if (visit !== entry) return;
        const screen = document.querySelector(".stage:not([inert])");
        metric("resume.frame", { screen: entry.screen, ms: elapsed(started), hidden: document.hidden,
          mounted: !!screen, posts: screen?.querySelectorAll("[data-post]").length, top: screen?.querySelector(".screen")?.scrollTop });
      });
    }
  });
  const off = routes.subscribe(observe);
  observe();
  return () => {
    resume();
    off();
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
  return (outcome: string, total: number, added = Math.max(0, total - before)) =>
    metric("more", { feed, ms: elapsed(start), outcome, added, total });
}
