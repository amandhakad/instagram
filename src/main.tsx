import { checkpoint, watchChecks } from "./data/checkpoint";
import { script, viewers, loadViewers } from "./startup";
import { FEEDS, homeKey } from "./shared/feeds";
import { installMetrics, elapsed, metric } from "./data/metrics.ts";
import { installNavigation } from "./navigation";
import { connect } from "hacklet/sdk";
import { createRouter } from "hacklet/sdk/router";
import type { Alerts } from "./alerts/watch";
import { CONTEXTS, createAppData } from "./data/index";
import { decide } from "./data/presentation";
import { ORIGIN } from "./model";
import { OVERLAY_SCREENS, ROUTES, signInUrl } from "./routes";
import { bindReels, resuming } from "./reels/navigation";
import "./theme.css";

/** Instagram's story and reels viewers add a history entry for each item, so Back from them may never leave. */
const VIEWER = /^\/(stories|reels)\//;
const inViewer = (url: string) => url !== "" && VIEWER.test(new URL(url).pathname);
/** How long Done's own step back gets before the applet checks where it landed. */
const SETTLE_MS = 1500;

/**
 * Starts the applet: the router decides what shows, the data layer holds what the page module
 * publishes, and the renderer draws from both. Each part is closed when Hacklet retires the document.
 */
async function start() {
  const connecting = connect();
  const rendering = elapsed();
  const loading = import("./view/react").catch(() => null);
  const hacklet = await connecting;
  const connected = elapsed();
  const router = createRouter(hacklet, {
    routes: ROUTES,
    screens: OVERLAY_SCREENS,
    account: { signedIn: { reader: "account" }, signInUrl },
    decide,
  });
  const stopMetrics = installMetrics(hacklet, router, Math.round(script), connected);
  const data = createAppData(hacklet, router, () => {
    if (!CONTEXTS.some(id => id === router.state.active)) return false;
    router.navigate({ context: "primary", url: ORIGIN + "/", mode: "replace", sameDocument: false, skipGuard: true });
    return true;
  });
  const stopChecks = watchChecks(hacklet, router, CONTEXTS);
  const primary = router.status("primary");
  if (router.state.active === "primary" && router.screen()?.id === "home" && primary.url && primary.signedIn !== false) {
    const key = homeKey(new URL(primary.url).searchParams.get("variant"));
    data.feed(FEEDS.home, key, "primary");
  }
  bindReels(hacklet, router, data);
  const stopNavigation = installNavigation(hacklet, router, data);
  // Done on a story or reels page steps the website back. When that step lands in the viewer
  // again (the entry before a reel is /reels/, which opens a reel), go Home instead. Navigating
  // at once would race the step back, so the check waits for it.
  router.onDone(id => {
    // The native Reels pager (decision-0021) or a return to it owns the step back.
    if (checkpoint.getSnapshot() || id !== "primary" || !inViewer(router.status(id).url) || router.state.overlay.length > 0 || resuming()) return;
    const epoch = data.epoch.getSnapshot();
    setTimeout(() => {
      if (!checkpoint.getSnapshot() && epoch === data.epoch.getSnapshot() && inViewer(router.status(id).url) && router.state.overlay.length === 0 && !resuming()) router.navigate({ url: `${ORIGIN}/`, context: id, mode: "replace" });
    }, SETTLE_MS);
  });
  // Notifications follow the settings: on, off and the kinds, from the stored document on.
  let alerts: Alerts | undefined;
  const configure = () => {
    const modules = viewers.getSnapshot();
    if (!modules) return;
    alerts ??= modules.createAlerts({ hacklet, router, session: data.session });
    const { settings, key, count } = data.settings.getSnapshot();
    if (key && !data.actions.switching.getSnapshot()) alerts.configure(modules.prefsOf(settings), key, count ?? 1);
    else alerts.close();
  };
  const flushDrafts = () => { if (document.visibilityState === "hidden") data.drafts.flush(); };
  document.addEventListener("visibilitychange", flushDrafts);
  let unwatchSettings = () => {};
  const stopSwitch = data.actions.switching.subscribe(configure);
  const stopWaiting = viewers.subscribe(() => {
    const modules = viewers.getSnapshot();
    if (!modules) return;
    modules.installMusic(hacklet, router);
    unwatchSettings = data.settings.subscribe(configure);
    configure();
  });
  // A stalled first page must not prevent notification setup indefinitely.
  const fallback = setTimeout(loadViewers, 12_000);
  const container = document.getElementById("root") ?? document.body.appendChild(document.createElement("div"));
  let retired = false;
  let unmount = () => {};
  hacklet.onRetired(() => {
    retired = true;
    document.removeEventListener("visibilitychange", flushDrafts);
    stopSwitch();
    stopChecks();
    stopNavigation();
    stopMetrics();
    unmount();
    stopWaiting();
    clearTimeout(fallback);
    unwatchSettings();
    alerts?.close();
    data.close();
    router.destroy();
  });
  const renderer = await loading;
  if (retired) return;
  metric("chunk", { part: "renderer", ms: elapsed(rendering), ok: !!renderer });
  if (!renderer) {
    const message = document.createElement("p");
    message.textContent = "Couldn't load Instagram's screens.";
    message.setAttribute("role", "alert");
    const open = document.createElement("button");
    open.className = "secondary";
    open.textContent = "View website ↗";
    open.onclick = () => router.viewWebsite(router.state.active);
    container.replaceChildren(message, open);
    hacklet.ready();
    return;
  }
  unmount = renderer.renderReact(container, { hacklet, router, data });
}

void start();
