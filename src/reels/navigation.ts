/** Reels host navigation stays available before the viewer chunk loads. */
import { scoped } from "../data/account.ts";
import { measuring } from "../data/metrics.ts";
import { ORIGIN } from "../model.ts";
import { requestedTab } from "../tabs.ts";
import type { Hacklet } from "hacklet/sdk";
import type { AppData } from "../data/index.ts";
import type { Router } from "hacklet/sdk/router";

let bound: { hacklet: Hacklet; router: Router; data: AppData } | null = null;

/** Gives the session the connection and the router; once, from `main.tsx`. */
export function bindReels(hacklet: Hacklet, router: Router, data: AppData) {
  bound = { hacklet, router, data };
}

export function binding() {
  if (!bound) throw new Error("bindReels was not called");
  return bound;
}

// ---- Hosts ------------------------------------------------------------------------------------

/**
 * Where the open Reels overlays started: the context and its history index when the first pager or
 * audio page opened. The hidden page's moves push one entry past it and replace after that, so the
 * overlays own at most one entry of their own (see `go`).
 */
let opened: { context: string; index: number } | null = null;
/** Set when the person closed the last Reels overlay: hosts at or past `index` step back. */
let leaving: { context: string; index: number } | null = null;

const indexOf = (context: string) => binding().hacklet.context(context).state.index;

/** A pager or audio page opened; the first one of a stack records where the stack started. */
export function noteOpened(context: string) {
  leaving = null;
  if (opened?.context !== context) opened = { context, index: indexOf(context) };
}
/** The person closed the last Reels overlay: hosts the Back brings to the front step back too. */
export function markLeaving(context = opened?.context ?? "primary") {
  leaving = opened?.context === context ? opened : { context, index: indexOf(context) };
  opened = null;
}
export const clearLeaving = () => { leaving = null; };
/** Whether the overlay closing now is the last Reels overlay (a pager or an audio page). */
export function lastReelsOverlay(): boolean {
  return binding().router.state.overlay.filter(entry => entry.id === "reels" || entry.id === "audio").length <= 1;
}
/**
 * Whether a host of `context` in front now steps back: the person closed the Reels overlays, the
 * host's entry is one of theirs, and the person did not navigate since.
 */
export function stepsBack(context: string): boolean {
  if (!leaving || leaving.context !== context) return false;
  const from = binding().router.visit().from;
  if (from === "navigate" || from === "select") { leaving = null; return false; }
  return from !== "start" && indexOf(context) >= leaving.index;
}

/** Resolve only the live host. A pending Back already has a different screen key. */
export function resolveHost(key: string, target: { screen: string; params: Record<string, string> } | null) {
  const { router, hacklet } = binding();
  const screen = router.screen();
  if (requestedTab.getSnapshot() && requestedTab.getSnapshot() !== "reels") return;
  if (screen?.key !== key || router.revealed() || router.state.overlay.length || router.state.leaveGuard) return;
  const context = screen.context;
  const resume = takeResume();
  const pop = router.transition.kind === "pop";
  const leave = stepsBack(context);
  if (measuring()) hacklet.debug("reels.host", { pop, leave, resume: !!resume, index: screen.index, fallback: !target });
  if (resume) router.navigate({ screen: resume.id, params: resume.params });
  else if (target && (!pop || requestedTab.getSnapshot() === "reels") && !leave) router.navigate(target);
  else if (target && leave && router.state.contexts[context].canGoBack) router.back();
  else {
    clearLeaving();
    const path = context === "direct" ? "/direct/inbox/" : context === "explore" ? "/explore/" : "/";
    router.navigate({ context, url: ORIGIN + path, mode: "replace" });
  }
}

/** The overlay to open again once the website, shown for something only it does, is left. */
let resume: { id: string; params: Record<string, string>; at: number } | null = null;
/** The overlay to open again, once; forgotten after ten minutes. */
export function takeResume() {
  const entry = resume;
  resume = null;
  return entry && Date.now() - entry.at < 600_000 ? entry : null;
}
/** Whether an overlay waits to open again after the website; `main.tsx`'s Done check leaves it be. */
export const resuming = () => resume !== null && Date.now() - resume.at < 600_000;

/** Shows the website of the pager's context, and opens `id` again once it is left (Done or Back). */
export function showWebsite(id: string, params: Record<string, string>, context: string) {
  resume = { id, params: { ...params }, at: Date.now() };
  binding().router.viewWebsite(context);
}

export const reelMode = (context: string) =>
  opened?.context === context && indexOf(context) > opened.index ? "replace" : "push";

scoped(() => { opened = leaving = resume = null; });
