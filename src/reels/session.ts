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
import { measuring, type WriteClock } from "../data/metrics.ts";
import type { WriteInput } from "../data/actions.ts";
import type { RouteStatus } from "hacklet/sdk/react";
import { ORIGIN, postRef } from "../model.ts";
import type { AudioInfo } from "../shared/music.ts";
import { audioIdOf, isReelsTabPath, reelsUserOf, reelsKey } from "../shared/reels.ts";

import { binding, reelMode } from "./navigation.ts";
export { bindReels, clearLeaving, lastReelsOverlay, markLeaving, noteOpened, resolveHost, resuming, showWebsite, stepsBack } from "./navigation.ts";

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
  notice = null;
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
    const mode = reelMode(context);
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

interface AlignmentReport { status: string; playing?: number; animations?: number; players?: number; proven?: number; routeMatch?: boolean; controls?: number }

/** Follow one settled swipe. A later write always proves its control afresh. */
export function alignPlayer(context: string, code: string, advance: number) {
  let cancelled = false;
  void serial(context, async () => {
    const { hacklet, router } = binding();
    if (cancelled || router.revealed() || router.state.active !== context || !isReelsTabPath(pathOf(router.status(context).url))) return;
    const result = await hacklet.context(context).invoke<AlignmentReport>("reels.go",
      { action: "like", code, reel: code, on: true, advance, measure: measuring() }, { deadlineMs: 1000 });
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
  const tab = paramsOf(pager?.params).source === "tab";
  const ownsTab = () => current() && router.screen()?.key === pager?.key && !router.revealed();
  return data.actions.write({ ...input, reel: code, prepare: async (clock, remaining) => {
    if (!current()) return false;
    const started = performance.now();
    const page = hacklet.context(context);
    const aligned = alignment?.context === context && alignment.code === code && alignment.generation === page.state.generation &&
      performance.now() - alignment.at < 3000 && isReelsTabPath(pathOf(page.state.url)) && (action === "like" || action === "save");
    const locate = (move: boolean) => page.invoke<AlignmentReport>("reels.go", {
      reel: code, code, action, on, move, user: action === "follow" ? target : undefined,
    }, { deadlineMs: 1200 });
    const individual = !tab && action !== "follow" && individualReel(pathOf(page.state.url), code);
    if (individual) return "individual";
    let result = aligned || (action === "follow" && !on) ? null : await locate(true);
    // A swipe can return from scrolling before the next player has mounted.
    if (tab && result && (result.value?.status === "not-found" || !result.value && result.outcome === "observed") && isReelsTabPath(pathOf(page.state.url))) {
      await new Promise(resolve => setTimeout(resolve, 160));
      if (!ownsTab()) return false;
      result = await locate(false);
    }
    if (!current()) return false;
    const status = aligned ? "recent" : result?.value?.status;
    const here = aligned || result?.outcome === "observed" && (!status || status === "aligned" || status === "satisfied");
    if (measuring()) hacklet.debug("reels.target", { status: status ?? result?.outcome, here, routeMatch: result?.value?.routeMatch, controls: result?.value?.controls, players: result?.value?.players, proven: result?.value?.proven, ms: Math.round(performance.now() - started) });
    if (here) return "here";
    if (status === "busy") return "busy";
    if (status === "ambiguous" || status === "bad-args") return false;
    if (tab && !(action === "follow" && !on)) return false;
    if (tab && isReelsTabPath(pathOf(page.state.url))) restoreIndex = page.state.index;
    // The Following menu belongs to the profile. An individual permalink
    // can instead present an unrelated author's suggested follow button.
    const profile = action === "follow" && !on;
    const destination = profile ? "/" + target.toLowerCase() + "/" : "/reel/" + code + "/";
    const ok = await go(context, ORIGIN + destination, path => profile ? path.toLowerCase() === destination : individualReel(path, code),
      Math.max(0, remaining - (performance.now() - started)), clock);
    return ok && current() ? "individual" : false;
  } }).then(outcome => {
    if (restoreIndex !== undefined && outcome !== "unknown" && outcome !== "superseded" && ownsTab()) {
      const from = restoreIndex;
      void serial(context, async () => {
        const page = hacklet.context(context);
        const path = pathOf(page.state.url);
        if (!ownsTab() || !(action === "follow" && !on ? path.toLowerCase() === "/" + target.toLowerCase() + "/" : individualReel(path, code))) return;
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
export async function moreReels(params: PagerParams, current: () => boolean, retry: boolean): Promise<boolean> {
  const { context, source } = params;
  const { hacklet, router } = binding();
  const site = hacklet.context(context);
  const page = sourcePage(params);
  const turn = accountEpoch;
  const active = () => current() && turn === accountEpoch && !checkpoint.getSnapshot() &&
    router.state.active === context && !router.revealed();
  if (!active()) return false;
  if (!page.here(pathOf(router.status(context).url))) {
    return serial(context, async () => active() && go(context, page.url, page.here), false);
  }
  if (retry && source === "tab") {
    const restarted = await serial(context, async () => {
      if (!active() || site.state.loading || !site.state.bound) return false;
      const { generation, url } = site.state;
      const check = await site.command<boolean>("reels.restartable", {}, { deadlineMs: 900 });
      if (!active() || check.outcome !== "done" || check.value !== true ||
          site.state.loading || site.state.generation !== generation || site.state.url !== url) return false;
      if (measuring()) hacklet.debug("reels.page", { reason: "restart" });
      alignment = null;
      await site.navigate(page.url, { mode: "replace", sameDocument: false });
      return true;
    }, false);
    if (!restarted) return false;
  }

  // A restarted tab may publish its seed well before mounting a video.
  // Wait outside the context queue so alignment and writes can proceed.
  let moves = 0;
  let crossed = false;
  let back = false;
  const started = performance.now();
  for (let attempt = 0; active() && attempt < 12; attempt++) {
    const result = await serial(context, async () => {
      if (!active() || !page.here(pathOf(router.status(context).url))) return null;
      if (alignment?.context === context) alignment = null;
      return site.command<{ reason?: string; count?: number }>("reels.more",
        { key: feedKeyOf(params), back }, { deadlineMs: 900 });
    }, null);
    if (!result || !active()) return false;
    const reason = result.value?.reason ?? result.action.code ?? result.outcome;
    if (measuring()) hacklet.debug("reels.page", { attempt, reason, count: result.value?.count, back, moves });
    if (reason === "layout" || result.outcome === "retry") {
      if (performance.now() - started > (source === "tab" ? 5000 : 1500)) return false;
    } else if (result.outcome !== "done") return false;
    else if (reason === "bottom") {
      if (crossed) return true;
      back = crossed = true;
    } else if (result.value?.reason) return false;
    else {
      if (source !== "tab") return true;
      if (!back && (++moves >= 4 || crossed)) return true;
      back = false;
    }
    await new Promise(resolve => setTimeout(resolve, reason === "bottom" ? 900 : 500));
  }
  return moves > 0;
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
