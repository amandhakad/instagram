/**
 * The Reels session (decision-0021): where each pager is, the writes it showed, playback, and the
 * moves of Instagram's hidden page that serve it. Module state, so a pager that remounts (the tab
 * chosen again, a music service's website shown and left) opens where it was.
 *
 * The pager is an overlay screen, so Instagram's own history entries (one per reel) never remount
 * it. Reels' pages (`/reels/`, `/reel/<code>/`, `/reels/audio/<id>/`) are hosts: in front with no
 * overlay, a host opens its overlay, or steps back when the person just closed one.
 */
import { checkpoint } from "../data/checkpoint.ts";
import { epoch as accountEpoch, scoped } from "../data/account.ts";
import { requestedTab } from "../tabs.ts";
import { measuring, type WriteClock } from "../data/metrics.ts";
import type { Hacklet } from "hacklet/sdk";
import type { AppData } from "../data/index.ts";
import type { WriteInput } from "../data/actions.ts";
import type { Router } from "hacklet/sdk/router";
import type { RouteStatus } from "hacklet/sdk/react";
import { ORIGIN, postRef } from "../model.ts";
import type { AudioInfo } from "../shared/music.ts";
import { audioIdOf, isReelsTabPath, reelsUserOf, reelsKey } from "../shared/reels.ts";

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

let alignment: { context: string; code: string; generation: number; at: number } | null = null;
scoped(() => {
  alignment = null;
  places.clear();
  commentsAdded.clear();
  audios.clear();
  opened = leaving = resume = notice = null;
});

function serial<T>(context: string, run: () => Promise<T>, cancelled: T): Promise<T> {
  const turn = accountEpoch;
  return binding().data.actions.move(context, async () => {
    if (turn !== accountEpoch) return cancelled;
    const result = await run();
    return turn === accountEpoch ? result : cancelled;
  }, cancelled);
}

/** Takes the context's page to `url` and waits until it is ready. */
async function go(context: string, url: string, here: (path: string) => boolean, timeout = 12_000, clock?: WriteClock): Promise<boolean> {
  const { hacklet, router } = binding();
  if (checkpoint.getSnapshot()) return false;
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

interface AlignmentReport { status: string; playing?: number; animations?: number; players?: number; proven?: number }

/** Follow one settled swipe. A later write always proves its control afresh. */
export function alignPlayer(context: string, code: string, advance: number) {
  let cancelled = false;
  void serial(context, async () => {
    const { hacklet, router } = binding();
    if (cancelled || !isReelsTabPath(pathOf(router.status(context).url))) return;
    const result = await hacklet.context(context).invoke<AlignmentReport>("reels.go",
      { action: "like", code, reel: code, on: true, advance }, { deadlineMs: 1000 });
    if (!cancelled && (result.value?.status === "aligned" || result.value?.status === "satisfied")) {
      alignment = { context, code, generation: hacklet.context(context).state.generation, at: performance.now() };
    }
    if (measuring()) hacklet.debug("reels.align", { status: result.value?.status ?? result.outcome, advance, animations: result.value?.animations, playing: result.value?.playing, players: result.value?.players, proven: result.value?.proven });
  }, undefined).catch(() => undefined);
  return () => { cancelled = true; };
}

const individualReel = (path: string, code: string) =>
  !isReelsTabPath(path) && postRef(path)?.code === code;

/** Prepare inside the context queue. Alignment never grants permission to click. */
export function writeOnReel(input: WriteInput & { code: string }) {
  const { hacklet, router, data } = binding();
  const { context, code, action, on, target } = input;
  const pager = [...router.state.overlay].reverse().find(item => item.id === "reels");
  const turn = accountEpoch;
  const current = () => !checkpoint.getSnapshot() && turn === accountEpoch && router.state.active === context &&
    router.state.overlay.some(item => item.key === pager?.key);
  let restoreIndex: number | undefined;
  const tab = pager?.params.source === "tab";
  const ownsTab = () => current() && router.screen()?.key === pager?.key && !router.revealed();
  return data.actions.write({ ...input, reel: code, prepare: async (clock, remaining) => {
    if (!current()) return false;
    const started = performance.now();
    const page = hacklet.context(context);
    const aligned = alignment?.context === context && alignment.code === code && alignment.generation === page.state.generation &&
      performance.now() - alignment.at < 3000 && isReelsTabPath(pathOf(page.state.url)) && action === "like";
    const locate = () => page.invoke<AlignmentReport>("reels.go", {
      reel: code, code, action, on, user: action === "follow" ? target : undefined,
    }, { deadlineMs: 1200 });
    let result = aligned ? null : await locate();
    // A swipe can return from scrolling before the next player has mounted.
    if (tab && result?.value?.status === "not-found" && isReelsTabPath(pathOf(page.state.url))) {
      await new Promise(resolve => setTimeout(resolve, 160));
      if (!ownsTab()) return false;
      result = await locate();
    }
    if (!current()) return false;
    const status = aligned ? "recent" : result?.value?.status;
    const here = aligned || result?.outcome === "observed" && (!status || status === "aligned" || status === "satisfied");
    if (measuring()) hacklet.debug("reels.target", { status: status ?? result?.outcome, here, players: result?.value?.players, proven: result?.value?.proven, ms: Math.round(performance.now() - started) });
    if (here) return "here";
    if (status === "busy") return "busy";
    if (status === "ambiguous" || status === "bad-args") return false;
    if (tab && isReelsTabPath(pathOf(page.state.url))) restoreIndex = page.state.index;
    const ok = await go(context, ORIGIN + "/reel/" + code + "/", path => individualReel(path, code),
      Math.max(0, remaining - (performance.now() - started)), clock);
    return ok && current() ? "individual" : false;
  } }).then(outcome => {
    if (restoreIndex !== undefined && outcome !== "unknown" && outcome !== "superseded" && ownsTab()) {
      const from = restoreIndex;
      void serial(context, async () => {
        const page = hacklet.context(context);
        if (!ownsTab() || !individualReel(pathOf(page.state.url), code)) return;
        alignment = null;
        const back = page.state.index === from + 1;
        let restored = false;
        try {
          if (back) await page.back();
          else await page.navigate(ORIGIN + "/reels/", { mode: "replace" });
          restored = await waitFor(context, s => isReelsTabPath(pathOf(s.url)) && s.status === "ready", 2500);
        } finally {
          if (measuring()) hacklet.debug("reels.restore", { back, restored });
        }
      }, undefined);
    }
    return outcome;
  });
}

/** Open the individual permalink for website actions and media recovery. */
export function ensureReel(context: string, code: string): Promise<boolean> {
  return serial(context, () => go(context, `${ORIGIN}/reel/${code}/`, path => individualReel(path, code)), false);
}

/** The page shows post `code`'s comments, where Instagram lists them and takes a comment or a like. */
export function ensureComments(context: string, code: string): Promise<boolean> {
  const here = new RegExp(`^/(?:[A-Za-z0-9._]{1,30}/)?p/${code}/comments/?$`);
  return serial(context, () => go(context, `${ORIGIN}/p/${code}/comments/`, path => here.test(path)), false);
}

/** The page whose reels a source pages through. */
export function sourcePage(params: Pick<PagerParams, "source" | "key">): { url: string; here: (path: string) => boolean } {
  const key = params.key;
  if (params.source === "grid" && key) return { url: `${ORIGIN}/${key}/reels/`, here: path => reelsUserOf(path)?.toLowerCase() === key.toLowerCase() };
  if (params.source === "audio" && key) return { url: `${ORIGIN}/reels/audio/${key}/`, here: path => audioIdOf(path) === key };
  return { url: `${ORIGIN}/reels/`, here: isReelsTabPath };
}

export const feedKeyOf = (params: PagerParams) =>
  params.source === "grid" && params.key ? reelsKey({ kind: "user", user: params.key })
  : params.source === "audio" && params.key ? reelsKey({ kind: "audio", id: params.key }) : "tab";

export async function atReelLimit({ context, source }: PagerParams) {
  const { hacklet, router } = binding();
  if (checkpoint.getSnapshot() || source !== "tab" || router.state.active !== context || router.revealed()) return false;
  const result = await hacklet.context(context).command<boolean>("reels.limit", {}, { deadlineMs: 900 });
  return result.outcome === "done" && result.value === true;
}

/** Leave the queue free for writes as soon as the scroll has run. */
export function moreReels(params: PagerParams, current: () => boolean, retry: boolean): Promise<boolean> {
  const { context } = params;
  return serial(context, async () => {
    const { hacklet, router } = binding();
    if (!current() || router.state.active !== context || router.revealed()) return false;
    const page = sourcePage(params);
    if (!page.here(pathOf(router.status(context).url))) return go(context, page.url, page.here);
    const site = hacklet.context(context);
    // Reloading /reels/<code>/ can return the same exhausted clip set.
    // Only an explicit retry may request a fresh tab entry.
    if (retry && params.source === "tab") {
      if (measuring()) hacklet.debug("reels.page", { reason: "restart" });
      await site.navigate(page.url, { mode: "replace", sameDocument: false });
      return current();
    }
    for (let attempt = 0; attempt < 3 && current() && !checkpoint.getSnapshot(); attempt++) {
      const result = await site.command<{ reason?: string; count?: number }>("reels.more", { key: feedKeyOf(params) }, { deadlineMs: 900 });
      const reason = result.value?.reason ?? result.action.code ?? result.outcome;
      if (measuring()) hacklet.debug("reels.page", { attempt, reason, count: result.value?.count });
      if (reason !== "layout" || attempt === 2) return result.outcome === "done" &&
        (!result.value?.reason || reason === "bottom");
      await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
    }
    return false;
  }, false);
}

/** Takes the page to an audio's page, for its reels. */
export function ensureAudio(context: string, id: string): Promise<boolean> {
  const page = sourcePage({ source: "audio", key: id });
  return serial(context, () => go(context, page.url, page.here), false);
}

/** Runs a page command once the context's page shows reel `code`. */
export async function onReel(context: string, code: string, name: string, args: Record<string, unknown>, deadlineMs = 8000): Promise<"done" | "failed" | "retry"> {
  if (!await ensureReel(context, code)) return "failed";
  const result = await binding().hacklet.context(context).command(name, args, { deadlineMs });
  return result.outcome;
}
