import { storyReturn } from "./data/presentation";
import { owner } from './data/account';
import { checkpoint } from "./data/checkpoint";
import { chooseTab, installTabs } from "./tabs";
import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import type { AppData } from "./data/index";
import { ORIGIN, profileUrl } from "./model";
import { markLeaving, resolveHost, takeResume } from "./reels/navigation";

let story: { params: Record<string, string>; url: string } | null = null;
export function rememberStory(params: Record<string, string>, url: string) {
  const current = story = { params, url };
  return () => { if (story === current) story = null; };
}

const home = ORIGIN + "/";
export let profileBack: () => void;
export let finishAccountLogin: (source: string, index: number, url: string) => void;
let open: (url: string, pin: boolean, reviewContext?: string, read?: () => Promise<void>) => void;

export function reviewWebsite(url: string, context: string, read?: () => Promise<void>) {
  open(url, true, context, read);
}

/** Only a custom route opened explicitly as a website needs a user pin. */
export function openWebsite(url: string, pin = false) {
  open(url, pin);
}

export function installNavigation(hacklet: Hacklet, router: Router, data: AppData) {
  const stopTabs = installTabs(hacklet, router, data, key => {
    resolveHost(key, { screen: "reels", params: { source: "tab" } });
  });
  let origin: {
    context: string; url: string; index: number; pin: boolean;
    review?: { read?: () => Promise<void>; source: string; overlays: { screen: string; params: Record<string, string> }[] };
  } | null = null;
  const log = (event: string, ctx = router.state.active) => {
    if (!hacklet.limits.debugLog) return;
    const entry = router.state.contexts[ctx];
    hacklet.debug("navigation", { event, ctx, route: router.status(ctx).routeId, index: entry.index, pin: entry.pin });
  };
  open = (url, pin, reviewContext, read) => {
    const source = router.state.active;
    const context = reviewContext ?? source;
    const entry = router.state.contexts[context];
    const review = reviewContext ? {
      source, read, overlays: router.state.overlay.map(item => ({ screen: item.id, params: { ...item.params } })),
    } : undefined;
    origin = { context, url: router.status(context).url, index: entry.index, pin, review };
    log("open", context);
    if (!review || origin.url !== url) router.navigate({ context, url });
    if (pin) router.viewWebsite(context);
  };

  finishAccountLogin = (source, index, url) => {
    origin = { context: "primary", index, url, pin: true,
      review: { source, overlays: router.state.overlay.filter(item => item.id !== "accounts").map(item => ({ screen: item.id, params: { ...item.params } })) } };
    router.viewWebsite("primary");
  };

  // On a website-only route Hacklet already requested Back before calling onDone.
  // On a pinned post it only uncovered the post, so we still owe the feed one Back.
  const done = router.onDone(context => {
    if (checkpoint.getSnapshot()) { storyReturn.pending = false; origin = viewer = null; return; }
    if (viewer?.screen === "story" && viewer.context === context && !router.state.overlay.length) {
      const target = viewer;
      storyReturn.pending = false;
      viewer = null;
      if (router.status(context).signedIn !== false) router.navigate({ screen: "story", params: target.params });
      return;
    }
    if (origin?.context !== context) return;
    const from = origin;
    origin = null;
    log("done", context);
    const entry = router.state.contexts[context];
    if (router.state.active !== context || entry.pin === "auth") return;
    const oneStep = entry.index === from.index + 1 && entry.canGoBack;
    if (from.review) {
      data.actions.switching.set(false);
      if (router.status(context).signedIn === false) return;
      if (router.revealed()) {
        // On a website-only editor Done has already started a Back. The
        // overlay can return immediately while that navigation completes.
        if (from.review.overlays.at(-1)?.screen === "create") {
          for (const overlay of from.review.overlays) router.navigate(overlay);
          log("create-return");
        }
        return;
      }
      if (from.review.read) {
        const turn = data.epoch.getSnapshot();
        const screen = router.screen()?.key;
        void from.review.read().catch(() => {}).then(() => {
          if (turn === data.epoch.getSnapshot() && router.screen()?.key === screen && !router.revealed()) restore();
        });
      } else restore();
      function restore() {
        if (!from.review) return;
        if (oneStep) router.back();
        else if (from.url && router.status(context).url !== from.url) {
          router.navigate({ context, url: from.url, mode: "replace" });
        }
        if (from.review.source !== context) router.select(from.review.source);
        for (const overlay of from.review.overlays) router.navigate(overlay);
        log("review-return");
      }
      return;
    }
    if (from.pin && !router.revealed() && oneStep) router.back();
    else if (router.status(context).url !== from.url && (from.pin || !oneStep)) {
      router.navigate({ context, url: from.url, mode: "replace" });
    }
  });

  const backWithinProfile = () => {
    const context = router.state.active;
    const page = router.status(context);
    if (page.routeId?.startsWith("profile-") && page.params.user) {
      router.navigate({ context, url: profileUrl(page.params.user), mode: "replace" });
      return true;
    }
    const me = data.session.getSnapshot().value;
    if (context === "primary" && page.routeId === "profile" && me && page.params.user?.toLowerCase() === me.user.toLowerCase()) {
      chooseTab("home");
      return true;
    }
    return false;
  };
  profileBack = () => { if (!backWithinProfile()) router.back(); };

  const back = hacklet.onBack(() => {
    if (checkpoint.getSnapshot()) return false;
    const { active, overlay, leaveGuard, contexts } = router.state;
    if (leaveGuard) return false;
    if (overlay.length) {
      if (overlay.length === 1 && overlay[0].id === "audio") markLeaving(active);
      return false;
    }
    if (router.revealed()) {
      if (origin?.context !== active || contexts[active].pin === "auth") return false;
      log("back");
      router.done(active);
      return true;
    }
    if (backWithinProfile()) return true;
    const page = router.status(active);
    if (active === "explore" && page.routeId !== "explore" && !contexts.explore.canGoBack) {
      log("explore-root");
      router.navigate({ context: active, url: ORIGIN + "/explore/", mode: "replace", sameDocument: false });
      return true;
    }
    if (active === "primary" && (page.routeId === "reels-tab" || page.routeId === "reels-code")) {
      log("reels-home");
      chooseTab("home");
      return true;
    }
    if ((active === "direct" && page.routeId === "inbox") || (active === "explore" && page.routeId === "explore")) {
      log("home");
      chooseTab("home");
      return true;
    }
    if (active !== "primary" || page.routeId !== "home") return false;
    const list = document.querySelector<HTMLElement>(".stage:not([inert]) .screen");
    if (new URL(page.url).searchParams.has("variant")) router.navigate({ url: home, context: active, mode: "replace" });
    else if (list && list.scrollTop > 0) list.scrollTo({ top: 0 });
    else if (contexts.primary.canGoBack) hacklet.leave();
    else return false;
    return true;
  });

  let viewer: { screen: string; params: Record<string, string>; context: string } | null = null;
  let visible: string | null = null;
  let generation: number | undefined;
  const motion = (context: string, covered: boolean) => {
    if (!["primary", "explore", "direct"].includes(context)) return;
    const turn = data.epoch.getSnapshot();
    const version = data.actions.version.getSnapshot();
    type States = ReturnType<typeof import("./page/act").postStates>;
    const page = hacklet.context(context);
    const { generation, view, url } = page.state;
    const read = covered && router.state.active === context && page.state.bound && !page.state.loading;
    void page.command<States>("page.motion", { covered, account: read ? owner : null }, { deadlineMs: 1000 }).then(result => {
      const current = page.state;
      if (read && turn === data.epoch.getSnapshot() && version === data.actions.version.getSnapshot() &&
          current.bound && !current.loading && current.generation === generation && current.url === url &&
          current.view?.n === view?.n && !checkpoint.getSnapshot() && Array.isArray(result.value)) {
        data.actions.reconcile(context, result.value);
      }
      if (hacklet.limits.debugLog) hacklet.debug("page.motion", { context, covered, outcome: result.outcome, fields: result.value?.length });
    });
  };
  const syncWebsite = () => {
    const next = router.revealed();
    const documentId = next ? router.state.contexts[next].generation : undefined;
    if (next === visible && generation === documentId) return;
    const previous = visible;
    visible = next;
    generation = documentId;
    if (previous && previous !== next) motion(previous, true);
    if (next) motion(next, false);
  };
  syncWebsite();
  let seq = -1;
  const observe = router.subscribe(() => {
    if (checkpoint.getSnapshot()) { storyReturn.pending = false; origin = viewer = null; return; }
    syncWebsite();
    const change = router.transition;
    if (seq === change.seq) return;
    seq = change.seq;
    if (change.kind === "cover" && data.actions.switching.getSnapshot()) data.actions.switching.set(false);
    if (change.kind === "reveal" || change.kind === "cover") log(change.kind);
    const from = change.from;
    if (change.kind === "reveal" && from?.id === "story" && story && !origin?.review) {
      const context = "primary";
      storyReturn.pending = true;
      viewer = { screen: "story", params: story.params, context };
      const page = hacklet.context(context);
      const aligned = page.state.url === story.url;
      if (hacklet.limits.debugLog) hacklet.debug("story.reveal", { aligned });
      if (!aligned) void page.navigate(story.url, { mode: "replace" }).catch(() => {});
      if (router.state.active !== context) router.viewWebsite(context);
    }
    if (!origin?.review && change.kind === "reveal" && from?.overlay && (from.id === "reels" || from.id === "audio") &&
        from.context === router.state.active && router.state.contexts[from.context].pin === "user") {
      viewer = { screen: from.id, params: { ...from.params }, context: from.context };
    }
    if (viewer && viewer.context !== router.state.active) { storyReturn.pending = false; viewer = null; }
    if (viewer && change.kind === "cover") {
      const target = viewer;
      storyReturn.pending = false;
      viewer = null;
      const resume = target.screen === "story" ? null : takeResume();
      if (router.status().signedIn !== false && !router.state.overlay.length) {
        router.navigate(resume ? { screen: resume.id, params: resume.params } : { screen: target.screen, params: target.params });
      }
    }
    if (origin && origin.context !== router.state.active) origin = null;
    if (change.kind === "cover" && origin && !origin.pin && router.status().url === origin.url) origin = null;
  });
  const reset = data.epoch.subscribe(() => { storyReturn.pending = false; origin = null; viewer = null; takeResume(); });
  return () => { stopTabs(); back(); done(); observe(); reset(); };
}
