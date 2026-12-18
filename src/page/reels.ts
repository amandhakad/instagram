/**
 * The page side of the native Reels (decision-0021). Instagram's hidden page keeps loading reels as
 * the website would: the Reels tab's page (`/reels/`), a profile's reels (`/<user>/reels/`) and an
 * audio page (`/reels/audio/<id>/`). This module copies its clips answers into the `reels` feed,
 * one list per source, and its commands move that page: scroll it for the next reels, or take it
 * to a reel or a page. The applet sends no request of its own.
 *
 * UNCONFIRMED shapes, read defensively: the GraphQL root names of the Reels tab
 * (`xdt_api__v1__clips__home__connection_v2` seen in the web client, any root naming `clips`
 * matches), the audio page's answer (`/api/v1/clips/music/`, any answer on an audio page with
 * media in it matches), the captions file (`video_subtitles_uri`) and the audio page's reel count.
 */
import type { FeedHandle, NetResponse, PageRuntime } from "hacklet/sdk/page";
import { ORIGIN, validCode, videoUrl } from "../model.ts";
import { locate, playerDistance, rememberAuthor, rememberPlayer } from "./act.ts";
import { audioOf } from "./audio.ts";
import { commentSource, joined, settle, type ListState } from "./lists.ts";
import { collectMedia, compact, embeddedAnswer, type endpointOf, graphqlRoots, hasMore, mediaOfNode, nodesOf, postOf } from "./normalize.ts";
import { GRID, commentFingerprint, commentId, commentHeart, commentRow, readComment } from "../adapter/read.ts";
import { commentEvidence, commentLikeOf } from "./mutations.ts";
import { REELS_FEEDS, REELS_MAX, audioIdOf, isReelsTabPath, reelsKey, reelsUserOf, type AudioPageValue, type ReelView } from "../shared/reels.ts";

type Json = Record<string, unknown>;
const obj = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);
const https = (value: unknown): string | null => (typeof value === "string" && value.startsWith("https://") && value.length < 2000 ? value : null);

/** The tab's first reels, rendered into the page with it. UNCONFIRMED name. */
const TAB_ROOTS = ["xdt_api__v1__clips__home__connection_v2"];
/** Bytes of one publish, under the SDK's 200,000. */
const BYTES_MAX = 180_000;

/** The source a page's path names: an audio page, a profile's reels, the tab. */
function sourceOfPath(path: string): string | null {
  const audio = audioIdOf(path);
  if (audio) return reelsKey({ kind: "audio", id: audio });
  const user = reelsUserOf(path);
  if (user) return reelsKey({ kind: "user", user });
  return isReelsTabPath(path) ? reelsKey({ kind: "tab" }) : null;
}

/** A v1 media object as a reel, or null when it is no video. */
export function reelOf(raw: unknown, edge = 720): ReelView | null {
  const post = postOf(raw, Date.now(), edge);
  const media = mediaOfNode(raw);
  if (!post || !media || post.media?.[0]?.kind !== "video" || !post.media[0].video) return null;
  const owner = obj(media.user) ?? obj(media.owner);
  const friendship = obj(owner?.friendship_status);
  const following = typeof friendship?.following === "boolean" ? friendship.following : null;
  return {
    ...post,
    kind: "reel",
    url: `${ORIGIN}/reel/${post.code}/`,
    // A reel's chrome shows its own caption; the carousel's other slides are none of its business.
    media: post.media.slice(0, 1),
    // The pager already has the poster and the first slide.
    images: [],
    following,
    likeCount: post.likes === null ? null : num(media.like_count),
    commentCount: post.comments === null ? null : num(media.comment_count),
    plays: compact(num(media.play_count) ?? num(media.ig_play_count) ?? num(media.view_count)),
    captions: https(media.video_subtitles_uri) ?? https(obj(media.video_subtitles)?.uri),
  };
}

/** The media objects of an answer root: its connection's nodes, else any media inside it. */
function mediaIn(root: unknown): unknown[] {
  const nodes = nodesOf(root).map(node => mediaOfNode(node) ?? node).filter(node => mediaOfNode(node));
  return nodes.length ? nodes : collectMedia(root, 60);
}

/** The audio of an audio page's answer: its `music_info` or `original_sound_info`, a few levels deep. */
export function audioPageOf(id: string, json: unknown): AudioPageValue {
  let audio: AudioPageValue["audio"] = null;
  let reels: string | null = null;
  let left = 4000;
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || --left < 0 || (audio && reels)) return;
    if (Array.isArray(value)) { for (const item of value.slice(0, 20)) walk(item, depth + 1); return; }
    const node = obj(value);
    if (!node) return;
    if (!audio && (obj(obj(node.music_info)?.music_asset_info) || obj(node.original_sound_info))) audio = audioOf({ clips_metadata: node });
    if (!reels) {
      const formatted = typeof node.formatted_clips_media_count === "string" ? node.formatted_clips_media_count.slice(0, 20) : null;
      const count = num(node.clips_count) ?? num(node.media_count);
      if (formatted || count !== null) reels = formatted && /\breels?$/i.test(formatted.trim()) ? formatted : `${formatted ?? compact(count)} reels`;
    }
    for (const child of Object.values(node)) if (typeof child === "object" && child !== null) walk(child, depth + 1);
  };
  walk(json, 0);
  return { id, audio, reels };
}

export function startReels(page: PageRuntime) {
  const handles = new Map<string, FeedHandle>();
  const handle = (name: string, key: string) => {
    const id = `${name}\u0000${key}`;
    let found = handles.get(id);
    if (!found) {
      found = page.feed(name, key);
      handles.set(id, found);
      if (handles.size > 32) handles.delete(handles.keys().next().value!);
    }
    return found;
  };
  /** The rows of each key, in order, each reel once. */
  const lists = new Map<string, ListState>();
  const add = (key: string, root: unknown, embedded = false, paging = true) => {
    const reels: ReelView[] = [];
    const view = page.document.defaultView;
    const short = view && Math.min(view.innerWidth, view.innerHeight);
    const edge = short ? Math.max(480, Math.min(720, Math.ceil(short * 1.5))) : 720;
    for (const raw of mediaIn(root)) {
      const reel = reelOf(raw, edge);
      if (!reel) continue;
      reels.push(reel);
      if (key === "tab") rememberAuthor(reel.code, reel.user, reel.id);
      const media = mediaOfNode(raw)!;
      const versions = Array.isArray(media.video_versions) ? media.video_versions.slice(0, 6) : [];
      const candidates = obj(media.image_versions2)?.candidates;
      const posters = Array.isArray(candidates) ? candidates.slice(0, 6) : [];
      for (const source of [reel.media?.[0]?.video, media.video_url, ...versions.map(item => obj(item)?.url)]) {
        const file = videoUrl(https(source));
        if (file) rememberPlayer(reel.code, file);
      }
      for (const source of [reel.poster, ...posters.map(item => obj(item)?.url)]) {
        const file = videoUrl(https(source));
        if (file) rememberPlayer(reel.code, file, true);
      }
    }
    const more = paging ? hasMore(root) ?? hasMore(obj(root)?.paging_info) : null;
    const empty = [obj(root)?.edges, obj(root)?.items].some(value => Array.isArray(value) && !value.length);
    if (!reels.length && !(empty && more === false)) return;
    const state: ListState = lists.get(key) ?? { rows: [], complete: undefined };
    lists.delete(key);
    lists.set(key, state);
    if (lists.size > 12) lists.delete(lists.keys().next().value!);
    const freshRows = reels.map((reel, index) => ({
      key: reel.code, value: embedded && !index ? { ...reel, embedded: true } : reel,
    }));
    state.rows = joined(state.rows, freshRows, "append");
    // settle marks a trimmed transfer incomplete. A retained tail can still be the site's last page.
    const end = more === false || (more === null && state.complete === true &&
      !freshRows.some(row => !state.texts?.has(row.key)));
    const changed = state.complete !== end;
    state.complete = end;
    if (settle(state, REELS_MAX, BYTES_MAX, true) || changed) {
      state.complete = end;
      handle(REELS_FEEDS.reels, key).publish(state.rows, { complete: end });
    }
  };

  const sourceHere = () => sourceOfPath(page.location.pathname);
  const audioHere = (json: unknown) => {
    const id = audioIdOf(page.location.pathname);
    if (!id) return;
    const found = audioPageOf(id, json);
    if (found.audio || found.reels) handle(REELS_FEEDS.audio, id).set(found);
  };

  const v1 = (path: string, json: unknown) => {
    if (path.startsWith("/clips/home/") || path.startsWith("/clips/discover/") || path.startsWith("/clips/trending/")) add(reelsKey({ kind: "tab" }), json);
    else if (path.startsWith("/clips/user/")) {
      const user = reelsUserOf(page.location.pathname);
      if (user) add(reelsKey({ kind: "user", user }), json);
    } else if (path.startsWith("/clips/music/") || audioIdOf(page.location.pathname)) {
      const key = audioIdOf(page.location.pathname);
      if (!key) return;
      audioHere(json);
      add(reelsKey({ kind: "audio", id: key }), json, false, path.startsWith("/clips/music/"));
    }
  };
  const graphql = (json: unknown, embedded = false) => {
    const roots = graphqlRoots(json);
    for (const [name, root] of Object.entries(roots)) {
      if (!/clips|reels|audio|music/.test(name) || /reels_tray|reels_media|story/.test(name)) continue;
      if (/clips__user/.test(name)) {
        const user = reelsUserOf(page.location.pathname);
        if (user) add(reelsKey({ kind: "user", user }), root);
      } else if (/music|audio/.test(name)) {
        const id = audioIdOf(page.location.pathname);
        if (!id) continue;
        audioHere(root);
        add(reelsKey({ kind: "audio", id }), root);
      } else if (sourceHere() === "tab") add("tab", root, embedded, /clips__(home|discover|trending)|reels__home/.test(name));
    }
  };

  // The tab's first reels come rendered into the page; once per document, before any answer.
  page.onDocument(doc => {
    if (sourceHere() !== "tab" || (lists.get("tab")?.rows.length ?? 0) > 0) return;
    try {
      const texts = [...doc.querySelectorAll('script[type="application/json"]')].map(script => script.textContent ?? "");
      const json = embeddedAnswer(texts, TAB_ROOTS);
      if (json) graphql(json, true);
    } catch {
      console.warn("REELS_READ_FAILED");
    }
  });

  return (response: NetResponse, endpoint: NonNullable<ReturnType<typeof endpointOf>>, json: unknown) => {
    if (response.status !== 200 || !response.body) return;
    if (endpoint.api === "v1" && !endpoint.path.startsWith("/clips/") && !response.body.includes("video_versions") && !response.body.includes("clips")) return;
    if (endpoint.api === "v1") v1(endpoint.path, json);
    else graphql(json);
  };
}

// ---- Commands -------------------------------------------------------------------------------

/** A CSS path from `body` to `element`, by child position: a target without marking the page. */
export function cssPath(element: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = element; node && node.tagName !== "BODY" && node.tagName !== "HTML"; node = node.parentElement) {
    const parent: Element | null = node.parentElement;
    if (!parent) break;
    parts.unshift(`${node.tagName.toLowerCase()}:nth-child(${[...parent.children].indexOf(node) + 1})`);
  }
  return ["body", ...parts].join(" > ");
}

/** The element that scrolls the page's reels: the tallest scrolling box with a video, or none (the window). */
function reelsScroller(doc: Document): Element | null {
  let best: Element | null = null;
  let room = 0;
  const view = doc.defaultView;
  for (const video of [...doc.querySelectorAll("video")].slice(0, 12)) {
    for (let node = video.parentElement; node && node !== doc.body; node = node.parentElement) {
      const style = view?.getComputedStyle(node);
      if (!style || !/(auto|scroll)/.test(style.overflowY)) continue;
      const extra = node.scrollHeight - node.clientHeight;
      if (extra > room && node.clientHeight > 0) { best = node; room = extra; }
      if (extra > 0) break;
    }
  }
  return best;
}

/** A pending page or dialog must survive a foreground paging timeout. */
export function restartableReels(doc: Document) {
  if (!isReelsTabPath(doc.location.pathname) || doc.querySelector('[role="dialog"], [role="alert"]')) return false;
  return !(reelsScroller(doc) ?? doc).querySelector('[role="progressbar"]');
}

/** A quiet physical bottom is only a temporary limit. Only the clips
 * response can prove the end of Instagram's feed. */
export function reelLimit(doc: Document) {
  if (!isReelsTabPath(doc.location.pathname) || doc.querySelector('[role="dialog"], [role="alert"]')) return false;
  const box = reelsScroller(doc);
  return !!box && box.clientHeight > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2 &&
    !box.querySelector('[role="progressbar"]');
}

/** Scroll past the last mounted player or tile. The foreground observes actual feed growth. */
export function moreReels(doc: Document, key?: unknown, back = false) {
  const source = sourceOfPath(doc.location.pathname);
  if (!source || source !== key) return { reason: "source" };
  if (doc.querySelector('[role="dialog"]')) return { reason: "dialog" };
  const box = source === "tab" ? reelsScroller(doc) : null;
  const root = box ?? doc;
  const items = root.querySelectorAll(source === "tab" ? "video" : `main :is(${GRID})`);
  const top = box?.getBoundingClientRect().top ?? 0;
  const offset = box?.scrollTop ?? doc.defaultView?.scrollY ?? 0;
  let bottom = 0;
  for (const item of [...items].slice(-12)) {
    const rect = item.getBoundingClientRect();
    if (rect.height > 0) bottom = Math.max(bottom, rect.bottom - top);
  }
  if (box) {
    const end = box.scrollHeight - box.clientHeight;
    if (offset >= end - 2 && !back) return { reason: "bottom", count: items.length };
    // Skipping directly to the last mounted video can miss the site's
    // penultimate snap point. Cross it once more if already at the bottom.
    bottom = back && offset >= end - 2 ? -Math.min(offset, box.clientHeight)
      : Math.min(end - offset, box.clientHeight);
  } else if (bottom <= 0 || back) return { reason: "layout", count: items.length };
  // Use a short, stable selector even when React nests the player deeply.
  for (const old of doc.querySelectorAll("[data-applet-reels]")) old.removeAttribute("data-applet-reels");
  box?.setAttribute("data-applet-reels", "");
  const target = box ? { target: { css: "[data-applet-reels]", strict: true } } : {};
  return {
    guard: (element: Element | null) => !box || element === box && box.isConnected,
    steps: [{ op: "scroll", ...target, to: { y: Math.ceil(offset + bottom) } }],
  };
}

function scrollPlayer(doc: Document, advance: number, control?: Element) {
  const box = reelsScroller(doc);
  const height = box?.clientHeight || doc.documentElement.clientHeight;
  const offset = box?.scrollTop ?? doc.defaultView?.scrollY ?? 0;
  const top = box?.getBoundingClientRect().top ?? 0;
  if (!height || (box && control && !box.contains(control))) return { status: "not-found" };
  const delta = control ? control.getBoundingClientRect().top - top - height / 2 : advance * height;
  for (const old of doc.querySelectorAll("[data-applet-align]")) old.removeAttribute("data-applet-align");
  box?.setAttribute("data-applet-align", "");
  const target = box ? { target: { css: "[data-applet-align]", strict: true } } : {};
  return {
    guard: (element: Element | null) => (!box || element === box && box.isConnected) &&
      !doc.querySelector('[role="dialog"]') && isReelsTabPath(doc.location.pathname),
    steps: [{ op: "scroll", ...target, to: { y: Math.max(0, Math.round(offset + delta)) } }],
  };
}

/** The pages `reels.go` takes the hidden page to. */
const GO = /^\/(reel\/[A-Za-z0-9_-]{5,60}\/|p\/[A-Za-z0-9_-]{5,60}\/comments\/|reels\/|reels\/audio\/\d{1,30}\/|[A-Za-z0-9._]{1,30}\/reels\/)$/;

/** `reels.go({ url })`: takes the page to a reel, its comments, the tab, an audio page or a profile's reels. */
export function goReels(doc: Document, args: { url?: unknown; reel?: unknown; advance?: unknown; move?: boolean; measure?: boolean }) {
  if (args?.reel !== undefined) {
    const { report, control: wanted } = locate(doc, args);
    if (args.move === false) {
      const box = wanted?.getBoundingClientRect();
      const visible = box && box.height > 0 && box.top >= 0 && box.bottom <= doc.documentElement.clientHeight;
      return { status: wanted ? visible ? "aligned" : "offscreen" : report.status,
        controls: report.controls, proven: report.proven, players: doc.querySelectorAll("video").length };
    }
    // Even a liked reel needs to move into view. This lookup never dispatches a click.
    const control = report.status === "satisfied" ? locate(doc, { ...args, on: !report.on }).control : wanted;
    const tab = isReelsTabPath(doc.location.pathname);
    if (!control && report.status === "not-found" && tab && validCode(args.reel)) {
      const swipe = args.advance === 1 || args.advance === -1 ? args.advance : 0;
      const advance = playerDistance(doc, args.reel, swipe);
      if (advance) return scrollPlayer(doc, advance);
    }
    if (!control) return { status: report.status, proven: report.proven, players: doc.querySelectorAll("video").length,
      routeMatch: doc.location.pathname.split("/")[2] === args.reel, controls: report.controls };
    const visible = (el: Element) => {
      const box = el.getBoundingClientRect();
      return box.height > 0 && box.top >= 0 && box.bottom <= doc.documentElement.clientHeight;
    };
    if (visible(control)) return !args.measure ? { status: "aligned" } : {
      status: "aligned",
      playing: [...doc.querySelectorAll("video")].filter(video => !video.paused).length,
      animations: doc.getAnimations?.().filter(animation => animation.playState === "running" &&
        animation.effect?.getTiming().iterations === Infinity).length,
    };
    if (tab) return scrollPlayer(doc, 0, control);
    for (const old of doc.querySelectorAll("[data-applet-align]")) old.removeAttribute("data-applet-align");
    control.setAttribute("data-applet-align", "");
    return {
      steps: [{ op: "scroll", target: { css: "[data-applet-align]", strict: true }, to: "intoView" }],
      guard: (element: Element | null) => element === control && control.isConnected,
      until: () => control.isConnected && visible(control),
      deadlineMs: 700,
    };
  }
  let url: URL;
  try { url = new URL(String(args?.url ?? ""), ORIGIN); } catch { return { ok: false, reason: "bad url" }; }
  if (url.origin !== ORIGIN || !GO.test(url.pathname)) return { ok: false, reason: "not a reels page" };
  if (doc.location.pathname === url.pathname) return { satisfied: true };
  return { steps: [{ op: "navigate", url: url.href }], navigates: true, deadlineMs: 15_000 };
}

/**
 * `comments.like({ code, id, on })`: clicks the heart of comment `id` on the post's page or its
 * comments page. Satisfied when it already shows `on`. UNCONFIRMED: the heart's label ("Like",
 * "Unlike") as the website draws it on a phone.
 */
export function likeComment(doc: Document, args: { code?: unknown; id?: unknown; on?: unknown; dryRun?: boolean; write?: string }) {
  const code = validCode(args?.code) ? args.code : null;
  const id = typeof args?.id === "string" && args.id.length < 80 ? args.id : null;
  const on = args?.on === true;
  if (!code || !id) return { status: "bad-args" };
  if (doc.querySelector('[role="dialog"]')) return { status: "busy" };
  const path = doc.location.pathname;
  if (!new RegExp("^/(?:[A-Za-z0-9._]{1,30}/)?(?:p|reel)/" + code + "/comments/?$").test(path)) return { status: "not-found" };
  const target = commentRowOf(doc, code, id);
  if (!target.row) return { status: "not-found", matches: target.matches, numeric: /^\d+$/.test(id) };
  const { row } = target;
  const control = commentHeart(row);
  if (!control) return { status: "no-control" };
  const { heart, button } = control;
  if ((heart.getAttribute("aria-label") === "Unlike") === on) return { satisfied: true };
  if (args.dryRun) return { status: "would-click", by: target.by };
  const since = Date.now();
  const time = row.querySelector("time")!;
  const fingerprint = commentFingerprint(time);
  const originalId = commentId(row);
  const evidence = () => {
    const server = /^\d+$/.test(id) ? id : originalId;
    const answer = server && commentLikeOf(server, on, since);
    if (answer) return answer;
    if (doc.location.pathname !== path || doc.querySelector('[role="dialog"]')) return null;
    // A first like may add a liked_by link, an unlike may remove it and
    // React may replace the SVG. Re-find the row, never the nearest heart.
    const current = commentRowOf(doc, code, id).row;
    const stamp = current?.querySelector("time");
    if (!current || !stamp || commentFingerprint(stamp) !== fingerprint) return null;
    const now = commentId(current);
    if (now === "" || server && now && server !== now) return null;
    const named = now && commentLikeOf(now, on, since);
    if (named) return named;
    const toggle = commentHeart(current);
    return toggle && (toggle.heart.getAttribute("aria-label") === "Unlike") === on
      ? { ok: true, dom: true } : null;
  };
  lastLike = { since, id, on, write: args.write, evidence, by: target.by };
  return {
    guard: (element: Element | null) => element === button && doc.location.pathname === path &&
      commentRowOf(doc, code, id).row === row && commentHeart(row)?.heart === heart && button.contains(heart) &&
      heart.getAttribute("aria-label") === (on ? "Like" : "Unlike") && !doc.querySelector('[role="dialog"]'),
    steps: [{ op: "click", target: { css: cssPath(button), strict: true } }],
    until: () => evidence() !== null,
    deadlineMs: 2000,
  };
}

let lastLike: { by: string; since: number; id: string; on: boolean; write?: string; evidence: () => { ok: boolean; dom?: boolean } | null } | undefined;

function commentRowOf(doc: Document, code: string, id: string) {
  const times = [...doc.querySelectorAll("main time")];
  const numeric = /^\d+$/.test(id);
  const direct = times.filter(time => {
    const server = commentId(commentRow(time));
    return numeric ? server === id : server !== "" && commentFingerprint(time) === id;
  });
  let by = numeric ? "id" : "fingerprint";
  let found = direct;
  if (!found.length && numeric) {
    const source = commentSource(doc, code, id);
    if (source) {
      by = "content";
      found = times.filter(time => {
        if (Date.parse(time.getAttribute("datetime") ?? "") !== source.time) return false;
        const item = readComment(time);
        return item && source.matches(item);
      });
    }
  }
  const row = found.length === 1 ? commentRow(found[0]) : null;
  const conflict = by === "content" && row && commentId(row) !== null;
  return { by, matches: found.length, row: conflict ? null : row };
}

export function commentState(doc: Document, args: { code?: unknown; id?: unknown }) {
  const { code, id } = args;
  if (!validCode(code) || typeof id !== "string" || !id || id.length >= 80 ||
      !new RegExp("^/(?:[A-Za-z0-9._]{1,30}/)?(?:p|reel)/" + code + "/comments/?$").test(doc.location.pathname) ||
      doc.querySelector('[role="dialog"]')) return null;
  const row = commentRowOf(doc, code, id).row;
  const control = row && commentHeart(row);
  return control ? { on: control.heart.getAttribute("aria-label") === "Unlike" } : null;
}

export function likeCommentResult(_doc: Document, args: { id?: unknown; on?: unknown; write?: unknown }) {
  const like = lastLike;
  if (!like || args.write !== like.write || args.id !== like.id || args.on !== like.on) return { answer: null };
  lastLike = undefined;
  const evidence = like.evidence();
  return { by: evidence?.dom ? "heart" : like.by, answer: evidence?.ok ?? null, numeric: /^\d+$/.test(like.id), ...commentEvidence(like.since) };
}
