import { script, viewers, loadViewers } from "./startup";
import { FEEDS, homeKey } from "./shared/feeds";
import { installMetrics, elapsed } from "./data/metrics.ts";
import { installNavigation } from "./navigation";
import { connect } from "hacklet/sdk";
import { createRouter } from "hacklet/sdk/router";
import { createAlerts, prefsOf } from "./alerts/watch";
import { CONTEXTS, createAppData } from "./data/index";
import { decide } from "./data/presentation";
import { ORIGIN } from "./model";
import { OVERLAY_SCREENS, ROUTES, signInUrl } from "./routes";
import { installMusic } from "./music/install";
import { bindReels, resuming } from "./reels/session";
import { renderReact } from "./view/react";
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
  noReferrer();
  const hacklet = await connect();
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
  const primary = router.status("primary");
  if (router.state.active === "primary" && router.screen()?.id === "home" && primary.url && primary.signedIn !== false) {
    const key = homeKey(new URL(primary.url).searchParams.get("variant"));
    data.feed(FEEDS.home, key, "primary");
  }
  installMusic(hacklet, router);
  bindReels(hacklet, router, data);
  const stopNavigation = installNavigation(hacklet, router, data);
  // Done on a story or reels page steps the website back. When that step lands in the viewer
  // again (the entry before a reel is /reels/, which opens a reel), go Home instead. Navigating
  // at once would race the step back, so the check waits for it.
  router.onDone(id => {
    // The native Reels pager (decision-0021) or a return to it owns the step back.
    if (id !== "primary" || !inViewer(router.status(id).url) || router.state.overlay.length > 0 || resuming()) return;
    const epoch = data.epoch.getSnapshot();
    setTimeout(() => {
      if (epoch === data.epoch.getSnapshot() && inViewer(router.status(id).url) && router.state.overlay.length === 0 && !resuming()) router.navigate({ url: `${ORIGIN}/`, context: id, mode: "replace" });
    }, SETTLE_MS);
  });
  // Notifications follow the settings: on, off and the kinds, from the stored document on.
  const alerts = createAlerts({ hacklet, router, session: data.session });
  const configure = () => {
    const { settings, key, count } = data.settings.getSnapshot();
    if (key) alerts.configure(prefsOf(settings), key, count ?? 1);
    else alerts.close();
  };
  const flushDrafts = () => { if (document.visibilityState === "hidden") data.drafts.flush(); };
  document.addEventListener("visibilitychange", flushDrafts);
  let unwatchSettings = () => {};
  const stopWaiting = viewers.subscribe(() => {
    unwatchSettings = data.settings.subscribe(configure);
    configure();
  });
  // A stalled first page must not prevent notification setup indefinitely.
  const fallback = setTimeout(loadViewers, 12_000);
  const container = document.getElementById("root") ?? document.body.appendChild(document.createElement("div"));
  const unmount = renderReact(container, { hacklet, router, data });
  hacklet.onRetired(() => {
    document.removeEventListener("visibilitychange", flushDrafts);
    stopNavigation();
    stopMetrics();
    unmount();
    stopWaiting();
    clearTimeout(fallback);
    unwatchSettings();
    alerts.close();
    data.close();
    router.destroy();
  });
}

/**
 * Instagram's CDN refuses a video asked for with another site's referrer, and a `<video>` has no
 * `referrerPolicy` of its own: the document sends no referrer, as the pictures already did.
 */
function noReferrer() {
  const meta = document.createElement("meta");
  meta.name = "referrer";
  meta.content = "no-referrer";
  document.head.prepend(meta);
}

void start();
