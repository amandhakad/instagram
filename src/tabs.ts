import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import type { AppData } from "./data/index.ts";
import { tab } from "./data/metrics.ts";
import { ORIGIN } from "./model.ts";
import type { TabId } from "./routes.ts";

let pending: TabId | null = null;
const listeners = new Set<() => void>();
export const requestedTab = {
  getSnapshot: () => pending,
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};
function request(value: TabId | null) {
  pending = value;
  for (const listener of listeners) listener();
}

export let chooseTab: (to: TabId) => void;

export function scrollFrontToTop() {
  const list = document.querySelector(".nv-stack > .stage:not([inert]) .screen");
  if (!list || list.scrollTop <= 8) return false;
  list.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return true;
}

export function installTabs(hacklet: Hacklet, router: Router, data: AppData, openReels: (key: string) => void) {
  let home: number | null = null;
  let peer: number | null = null;
  let stop = () => {};
  let last = "";
  function track() {
    const { index, url } = router.state.contexts.primary;
    if (!url || last === index + url) return;
    last = index + url;
    if (new URL(url).pathname === "/") {
      home = index;
      peer = null;
    } else if (home !== null && index <= home) home = peer = null;
    if (!pending && peer !== null && index < peer) peer = null;
  }
  track();
  const untrack = router.subscribe(track);
  const reset = data.epoch.subscribe(() => { stop(); last = ""; home = peer = null; });

  chooseTab = to => {
    stop();
    const { active, contexts, overlay, leaveGuard } = router.state;
    const dest = to === "messages" ? "direct" : to === "search" ? "explore" : "primary";
    const session = data.session.getSnapshot().value;
    const own = session ? "/" + session.user.toLowerCase() + "/" : null;
    const path = to === "profile" ? own : to === "reels" ? "/reels/" : "/";
    if (!path) { router.select("primary"); return; }
    const entry = contexts.primary;
    const page = router.status(dest);
    const currentPath = page.url ? new URL(page.url).pathname.toLowerCase() : "";
    const top = overlay.at(-1);
    const atRoot = to === "search" ? page.routeId === "explore" : to === "messages" ? page.routeId === "inbox"
      : to === "reels" ? top?.id === "reels" && (top.params.source ?? "tab") === "tab"
      : currentPath === path && !(to === "home" && active === dest && !top && new URL(page.url).searchParams.has("variant"));
    if (active === dest && atRoot && (!top || to === "reels")) {
      tab(to, "select");
      if (to === "reels") window.dispatchEvent(new Event("instagram.reselectReels"));
      else if (!scrollFrontToTop()) void data.refresh.run(dest, "tab");
      return;
    }
    if (to === "search" && page.url && !atRoot && !currentPath.startsWith("/explore/")) {
      tab(to, "replace", () => router.state.active === "explore" && router.status("explore").routeId === "explore");
      router.navigate({ context: "explore", url: ORIGIN + "/explore/", mode: "replace", sameDocument: false });
      return;
    }
    const here = entry.index;
    const root = to === "home" ? home : peer ?? home;
    const depth = root === null ? 0 : here - root;
    const rewind = dest === "primary" && depth > 0 && entry.canGoBack && !leaveGuard;
    const select = dest !== "primary" || (atRoot && !rewind);
    const mode = to !== "home" && root === home && root !== null ? "push" : "replace";
    request(to);
    const started = performance.now();
    const arrived = () => {
      const screen = router.screen();
      if (router.state.active !== dest || !screen) return false;
      if (dest !== "primary") return true;
      if (to === "reels") return screen.id === "reels" && (screen.params.source ?? "tab") === "tab";
      return screen.id === to && new URL(router.status(dest).url).pathname.toLowerCase() === path;
    };
    tab(to, select ? "select" : rewind ? "back" : mode, arrived);
    let waiting = rewind;
    const navigate = () => {
      if (to !== "home" && !leaveGuard) peer = router.state.contexts.primary.index + Number(mode === "push");
      router.navigate({ url: ORIGIN + path, context: "primary", mode });
      const host = router.screen();
      if (to === "reels" && host?.id === "reels-host" && host.context === "primary") openReels(host.key);
    };
    let frame = 0;
    const follow = () => {
      if (stop !== cancel) return;
      if (performance.now() - started > 2500) { stop(); return; }
      if (waiting && router.state.active !== "primary") { stop(); return; }
      if (waiting && router.state.contexts.primary.index === root) {
        waiting = false;
        if (!arrived()) navigate();
      }
      if (arrived()) { stop(); return; }
      frame = requestAnimationFrame(follow);
    };
    const cancel = () => { cancelAnimationFrame(frame); request(null); stop = () => {}; };
    stop = cancel;
    if (select) {
      if (active === dest && top && dest !== "primary" && !leaveGuard && !atRoot) router.select(dest);
      router.select(dest);
    } else if (rewind) {
      if (active !== "primary" || top) router.select("primary");
      // Router Back paints a one-step destination optimistically. Multi-step Back
      // has only the context API, which reports its destination through state.
      const before = router.status("primary").url;
      if (depth === 1) {
        router.back();
        // Back can consume a pending replacement without moving the context.
        // Only continue if the router synchronously exposed the underlying URL.
        const state = router.state;
        if (!arrived() && state.active === "primary" && !state.leaveGuard && !state.overlay.length &&
            before !== entry.url && router.status("primary").url === entry.url &&
            state.contexts.primary.index === here && state.contexts.primary.canGoBack) router.back();
      } else void hacklet.context("primary").back(depth).catch(() => {
        if (stop === cancel && router.state.active === "primary") { waiting = false; navigate(); }
      });
    } else navigate();
    frame = requestAnimationFrame(follow);
  };
  return () => { stop(); reset(); untrack(); };
}
