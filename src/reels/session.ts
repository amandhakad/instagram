/**
 * The Reels session (decision-0021): where each pager is, the writes it showed, playback, and the
 * moves of Instagram's hidden page that serve it. Module state, so a pager that remounts (the tab
 * chosen again, a music service's website shown and left) opens where it was.
 *
 * The pager is an overlay screen, so Instagram's own history entries (one per reel) never remount
 * it. Reels' pages (`/reels/`, `/reel/<code>/`, `/reels/audio/<id>/`) are hosts: in front with no
 * overlay, a host opens its overlay, or steps back when the person just closed one.
 */
import { epoch as accountEpoch, scoped } from "../data/account.ts";
import { measuring, startWrite, type WriteClock } from "../data/metrics.ts";
import type { Hacklet } from "hacklet/sdk";
import type { AppData } from "../data/index.ts";
import type { Outcome, WriteInput } from "../data/actions.ts";
import type { Router } from "hacklet/sdk/router";
import type { RouteStatus } from "hacklet/sdk/react";
import { ORIGIN, postRef } from "../model.ts";
import type { AudioInfo } from "../shared/music.ts";
import { audioIdOf, isReelsTabPath, reelsUserOf } from "../shared/reels.ts";

let bound: { hacklet: Hacklet; router: Router; data: AppData } | null = null;

/** Gives the session the connection and the router; once, from `main.tsx`. */
export function bindReels(hacklet: Hacklet, router: Router, data: AppData) {
  bound = { hacklet, router, data };
}

function binding() {
  if (!bound) throw new Error("bindReels was not called");
  return bound;
}

/** The pager's sources: the tab, a profile's reels, an audio's reels, one reel's link. */
export type PagerSource = "tab" | "grid" | "audio" | "code";

export interface PagerParams {
  source: PagerSource;
  /** The profile (grid) or the audio id (audio). */
  key?: string;
  /** The reel to open at. */
  code?: string;
  /** The context whose page serves the pager; primary by default. */
  context: string;
}

export const paramsOf = (raw: Readonly<Record<string, string>> | undefined): PagerParams => {
  const source = raw?.source;
  return {
    source: source === "grid" || source === "audio" || source === "code" ? source : "tab",
    key: raw?.key || undefined,
    code: raw?.code || undefined,
    context: raw?.context || "primary",
  };
};

/** The overlay params of a pager. */
export function pagerParams(params: Omit<PagerParams, "context"> & { context?: string }): Record<string, string> {
  const out: Record<string, string> = { source: params.source };
  if (params.key) out.key = params.key;
  if (params.code) out.code = params.code;
  if (params.context && params.context !== "primary") out.context = params.context;
  return out;
}

const remember = <V>(map: Map<string, V>, key: string, value: V, max: number) => {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
};

/** A pager's place, by source: the reel it shows. A link's pager starts at its reel each time. */
const places = new Map<string, string>();
export const placeKey = (params: PagerParams) =>
  `${params.context}:${params.source}:${params.key ?? ""}${params.source === "code" ? `:${params.code ?? ""}` : ""}`;
export const placeOf = (params: PagerParams) => places.get(placeKey(params)) ?? null;
export const setPlace = (params: PagerParams, code: string) => remember(places, placeKey(params), code, 20);

/** Writes Instagram took, by `action:target`: the reels feed keeps the copy it first had. */
const taken = new Map<string, boolean>();
export const takenOf = (action: string, target: string) => taken.get(`${action}:${target.toLowerCase()}`);
export const setTaken = (action: string, target: string, on: boolean) => remember(taken, `${action}:${target.toLowerCase()}`, on, 500);

/** Comments Instagram confirmed in this session, by reel code: the pager adds them to its count. */
const commentsAdded = new Map<string, number>();
const commentListeners = new Set<() => void>();
export const comments = {
  subscribe(listener: () => void) { commentListeners.add(listener); return () => { commentListeners.delete(listener); }; },
  added: (code: string) => commentsAdded.get(code) ?? 0,
  add(code: string) {
    remember(commentsAdded, code, (commentsAdded.get(code) ?? 0) + 1, 200);
    for (const listener of commentListeners) listener();
  },
};

/** Playback the person chose, for every reel of the session. */
export const playback = { muted: false, rate: 1, captions: false };

/** The audio each audio page was opened for, so its header draws at once. */
const audios = new Map<string, AudioInfo>();
export const audioSeed = (id: string) => audios.get(id) ?? null;
export const rememberAudio = (id: string, audio: AudioInfo) => remember(audios, id, audio, 50);

// ---- Notices ----------------------------------------------------------------------------------

type Listener = () => void;
let notice: { text: string; at: number } | null = null;
const noticeListeners = new Set<Listener>();
/** A short line the pager shows over the video, such as a write Instagram did not take. */
export function say(text: string) {
  notice = { text, at: Date.now() };
  for (const listener of noticeListeners) listener();
}
export const notices = {
  subscribe(listener: Listener) { noticeListeners.add(listener); return () => { noticeListeners.delete(listener); }; },
  getSnapshot: () => notice,
};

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
  if (screen?.key !== key || router.revealed() || router.state.overlay.length || router.state.leaveGuard) return;
  const context = screen.context;
  const resume = takeResume();
  const pop = router.transition.kind === "pop";
  const leave = stepsBack(context);
  if (measuring()) hacklet.debug("reels.host", { pop, leave, resume: !!resume, index: screen.index, fallback: !target });
  if (resume) router.navigate({ screen: resume.id, params: resume.params });
  else if (target && !pop && !leave) router.navigate(target);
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

// ---- The hidden page --------------------------------------------------------------------------

const pathOf = (url: string) => {
  try { return new URL(url).pathname; } catch { return ""; }
};

/** Waits until `test` holds for the context's status, or `ms` pass. */
function waitFor(context: string, test: (status: RouteStatus) => boolean, ms: number): Promise<boolean> {
  const { router } = binding();
  return new Promise(resolve => {
    if (test(router.status(context))) return resolve(true);
    let off = () => {};
    const timer = setTimeout(() => { off(); resolve(false); }, ms);
    off = router.subscribe(() => {
      if (!test(router.status(context))) return;
      clearTimeout(timer);
      off();
      resolve(true);
    });
  });
}

/** One move of a hidden page at a time: a like and the next reels never pull it two ways. */
let queue: Promise<unknown> = Promise.resolve();
scoped(() => {
  places.clear();
  taken.clear();
  commentsAdded.clear();
  audios.clear();
  opened = leaving = resume = notice = null;
  queue = Promise.resolve();
});

function serial<T>(run: () => Promise<T>, cancelled: T): Promise<T> {
  const turn = accountEpoch;
  const next = queue.then(async () => {
    if (turn !== accountEpoch) return cancelled;
    const result = await run();
    return turn === accountEpoch ? result : cancelled;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Takes the context's page to `url` and waits until it is ready. */
async function go(context: string, url: string, here: (path: string) => boolean, timeout = 12_000, clock?: WriteClock): Promise<boolean> {
  const { hacklet, router } = binding();
  const now = router.status(context);
  if (here(pathOf(now.url)) && now.status === "ready") return true;
  if (!here(pathOf(now.url))) {
    // The first move past the entry the overlays opened on pushes; later ones replace, so Back
    // never walks through the reels the hidden page showed.
    const mode = opened?.context === context && indexOf(context) > opened.index ? "replace" : "push";
    try {
      if (clock) clock.navigated = true;
      await hacklet.context(context).navigate(url, { mode });
    } catch {
      if (measuring()) hacklet.debug("reels.go", { mode, code: "NAVIGATION_FAILED" });
      return false;
    }
  }
  return waitFor(context, status => here(pathOf(status.url)) && status.status === "ready", timeout);
}

/** Follow one settled swipe. A later write always proves its control afresh. */
export function alignPlayer(context: string, code: string, advance: number) {
  let cancelled = false;
  void serial(async () => {
    const { hacklet, router } = binding();
    if (cancelled || !isReelsTabPath(pathOf(router.status(context).url))) return;
    const result = await hacklet.context(context).invoke<{ status: string }>("reels.go",
      { action: "like", code, reel: code, on: true, advance }, { deadlineMs: 1000 });
    if (measuring()) hacklet.debug("reels.align", { status: result.value?.status ?? result.outcome, advance });
  }, undefined).catch(() => undefined);
  return () => { cancelled = true; };
}

const individualReel = (path: string, code: string) =>
  !isReelsTabPath(path) && postRef(path)?.code === code;

/** Keep paging out of the way until the journal settles the one attempted write. */
export function writeOnReel(input: WriteInput & { code: string }): Promise<Outcome> {
  const { hacklet, router, data } = binding();
  const { context, code, action, on, target } = input;
  const clock = startWrite(action, context);
  let queued = false;
  const epoch = data.epoch.getSnapshot();
  const owner = data.session.getSnapshot().value;
  const pager = [...router.state.overlay].reverse().find(item => item.id === "reels");
  const current = () => data.epoch.getSnapshot() === epoch && router.state.active === context &&
    router.state.overlay.some(item => item.key === pager?.key);
  return serial(async (): Promise<Outcome> => {
    if (!owner || !current()) return "failed";
    const started = performance.now();
    const result = await hacklet.context(context).invoke<{ status: string }>("reels.go", {
      reel: code, code, action, on, user: action === "follow" ? target : undefined,
    }, { deadlineMs: 1200 });
    if (!current()) return "failed";
    const status = result.value?.status;
    if (clock) clock.code = status ?? result.code ?? result.outcome;
    const here = result.outcome === "observed" && (!status || status === "aligned" || status === "satisfied");
    if (measuring()) hacklet.debug("reels.target", { status: status ?? result.outcome, here, ms: Math.round(performance.now() - started) });
    if (status === "busy" || status === "ambiguous" || status === "bad-args") return "failed";
    const end = Date.now() + 15_000;
    if (!here && !await go(context, ORIGIN + "/reel/" + code + "/",
      path => individualReel(path, code), 15_000, clock)) return "failed";
    // The route can become ready before the primary session watch rebinds.
    if (current() && data.session.getSnapshot().status !== "ready") {
      await new Promise<void>(resolve => {
        const finish = () => { off(); clearTimeout(timer); resolve(); };
        const timer = setTimeout(finish, Math.max(0, end - Date.now()));
        const off = data.session.subscribe(() => {
          if (!current() || data.session.getSnapshot().status === "ready") finish();
        });
      });
    }
    const live = data.session.getSnapshot();
    if (!current() || live.status !== "ready" || !live.value || live.value.user !== owner.user) return "failed";
    queued = true;
    return data.actions.write({ ...input, clock, reel: here ? code : undefined });
  }, "failed").finally(() => { if (!queued) clock?.finish("failed"); });
}

/** Open the individual permalink for website actions and media recovery. */
export function ensureReel(context: string, code: string): Promise<boolean> {
  return serial(() => go(context, `${ORIGIN}/reel/${code}/`, path => individualReel(path, code)), false);
}

/** The page shows post `code`'s comments, where Instagram lists them and takes a comment or a like. */
export function ensureComments(context: string, code: string): Promise<boolean> {
  const here = new RegExp(`^/(?:[A-Za-z0-9._]{1,30}/)?p/${code}/comments/?$`);
  return serial(() => go(context, `${ORIGIN}/p/${code}/comments/`, path => here.test(path)), false);
}

/** The page whose reels a source pages through. */
export function sourcePage(params: Pick<PagerParams, "source" | "key">): { url: string; here: (path: string) => boolean } {
  const key = params.key;
  if (params.source === "grid" && key) return { url: `${ORIGIN}/${key}/reels/`, here: path => reelsUserOf(path)?.toLowerCase() === key.toLowerCase() };
  if (params.source === "audio" && key) return { url: `${ORIGIN}/reels/audio/${key}/`, here: path => audioIdOf(path) === key };
  return { url: `${ORIGIN}/reels/`, here: isReelsTabPath };
}

/**
 * Asks the page for the source's next reels: takes it back to the source's page when a write took
 * it away (a page loaded again starts with reels of its own), else scrolls it to the end.
 */
export function moreReels(params: PagerParams): Promise<boolean> {
  const turn = accountEpoch;
  return serial(async () => {
    const { hacklet, router } = binding();
    const page = sourcePage(params);
    const was = page.here(pathOf(router.status(params.context).url));
    if (!await go(params.context, page.url, page.here) || turn !== accountEpoch) return false;
    if (!was) return true;
    const result = await hacklet.context(params.context).command("reels.more", {}, { deadlineMs: 10_000 });
    return result.outcome === "done";
  }, false);
}

/** Takes the page to an audio's page, for its reels. */
export function ensureAudio(context: string, id: string): Promise<boolean> {
  const page = sourcePage({ source: "audio", key: id });
  return serial(() => go(context, page.url, page.here), false);
}

/** Runs a page command once the context's page shows reel `code`. */
export async function onReel(context: string, code: string, name: string, args: Record<string, unknown>, deadlineMs = 8000): Promise<"done" | "failed" | "retry"> {
  if (!await ensureReel(context, code)) return "failed";
  const result = await binding().hacklet.context(context).command(name, args, { deadlineMs });
  return result.outcome;
}
