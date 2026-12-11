/**
 * The Reels session (decision-0021): where each pager is, the writes it showed, playback, and the
 * moves of Instagram's hidden page that serve it. Module state, so a pager that remounts (the tab
 * chosen again, a music service's website shown and left) opens where it was.
 *
 * The pager is an overlay screen, so Instagram's own history entries (one per reel) never remount
 * it. Reels' pages (`/reels/`, `/reel/<code>/`, `/reels/audio/<id>/`) are hosts: in front with no
 * overlay, a host opens its overlay, or steps back when the person just closed one.
 */
import type { Hacklet } from "hacklet/sdk";
import type { Router } from "hacklet/sdk/router";
import type { RouteStatus } from "hacklet/sdk/react";
import { ORIGIN, postRef } from "../model.ts";
import type { AudioInfo } from "../shared/music.ts";
import { audioIdOf, isReelsTabPath, reelsUserOf } from "../shared/reels.ts";

let bound: { hacklet: Hacklet; router: Router } | null = null;

/** Gives the session the connection and the router; once, from `main.tsx`. */
export function bindReels(hacklet: Hacklet, router: Router) {
  bound = { hacklet, router };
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

/** Set when the person closed a pager: for a while, hosts the Back brings to the front step back too. */
let leavingUntil = 0;
const LEAVE_MS = 4000;
export const markLeaving = () => { leavingUntil = Date.now() + LEAVE_MS; };
export const clearLeaving = () => { leavingUntil = 0; };
/** Whether a host in front now steps back: the person closed a pager and did not navigate since. */
export function stepsBack(): boolean {
  if (Date.now() >= leavingUntil) return false;
  const from = binding().router.visit().from;
  return from !== "navigate" && from !== "select" && from !== "start";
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
function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

/** Takes the context's page to `url` (a page `reels.go` accepts) and waits until it is ready. */
async function go(context: string, url: string, here: (path: string) => boolean): Promise<boolean> {
  const { hacklet, router } = binding();
  const now = router.status(context);
  if (here(pathOf(now.url)) && now.status === "ready") return true;
  if (!here(pathOf(now.url))) {
    const result = await hacklet.context(context).command("reels.go", { url }, { deadlineMs: 15_000 });
    hacklet.debug("reels.go", { outcome: result.outcome });
    if (result.outcome === "failed") return false;
  }
  return waitFor(context, status => here(pathOf(status.url)) && status.status === "ready", 12_000);
}

/** The page shows reel `code`, so a like, save, follow or comment proves it there. */
export function ensureReel(context: string, code: string): Promise<boolean> {
  return serial(() => go(context, `${ORIGIN}/reel/${code}/`, path => postRef(path)?.code === code && !path.endsWith("/comments/")));
}

/** The page shows post `code`'s comments, where Instagram lists them and takes a comment or a like. */
export function ensureComments(context: string, code: string): Promise<boolean> {
  const here = new RegExp(`^/(?:[A-Za-z0-9._]{1,30}/)?p/${code}/comments/?$`);
  return serial(() => go(context, `${ORIGIN}/p/${code}/comments/`, path => here.test(path)));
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
  return serial(async () => {
    const { hacklet, router } = binding();
    const page = sourcePage(params);
    const was = page.here(pathOf(router.status(params.context).url));
    if (!await go(params.context, page.url, page.here)) return false;
    if (!was) return true;
    const result = await hacklet.context(params.context).command("reels.more", {}, { deadlineMs: 10_000 });
    return result.outcome === "done";
  });
}

/** Takes the page to an audio's page, for its reels. */
export function ensureAudio(context: string, id: string): Promise<boolean> {
  const page = sourcePage({ source: "audio", key: id });
  return serial(() => go(context, page.url, page.here));
}

/** Runs a page command once the context's page shows reel `code`. */
export async function onReel(context: string, code: string, name: string, args: Record<string, unknown>, deadlineMs = 8000): Promise<"done" | "failed" | "retry"> {
  if (!await ensureReel(context, code)) return "failed";
  const result = await binding().hacklet.context(context).command(name, args, { deadlineMs });
  return result.outcome;
}
