/**
 * The pager's data (decision-0021): its rows, kept in order for the session whatever the page
 * publishes next, and its writes, shown at once and confirmed by Instagram's page.
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { GridItem, PostView } from "../model.ts";
import { FEEDS, profileKey } from "../shared/feeds.ts";
import { REELS_FEEDS, type ReelView } from "../shared/reels.ts";
import type { Actions, WriteAction } from "../data/actions.ts";
import { useData, useFeed } from "../ui/data.ts";
import { ensureReel, placeKey, placeOf, say, setTaken, takenOf, type PagerParams } from "./session.ts";

/** A post as a reel, for a link's first reel before the reels answers name it. */
export function asReel(post: PostView): ReelView {
  return { ...post, following: null, likeCount: null, commentCount: null, plays: null, captions: null };
}

/** A grid tile as a reel: its picture only, until the reels answer comes. */
function tileReel(tile: GridItem): ReelView {
  return asReel({
    code: tile.code, url: tile.url, kind: "reel", user: "", avatar: null, verified: false, subtitle: null, subtitleUrl: null,
    suggested: false, images: tile.src ? [{ src: tile.src, alt: tile.alt }] : [], slides: 1, video: true, poster: tile.src,
    likes: null, comments: null, reposts: null, shares: null, liked: false, saved: false, caption: [], excerpt: false,
    time: null, dateTime: null, allComments: null,
  });
}

/** The video file of a reel, or null while only its picture is known. */
export const videoOf = (reel: ReelView | undefined) => reel?.media?.[0]?.kind === "video" ? reel.media[0].video ?? null : null;

/** The feed key of a source's reels on the page. */
export const feedKeyOf = (params: PagerParams) =>
  params.source === "grid" && params.key ? `user:${profileKey(params.key)}`
  : params.source === "audio" && params.key ? `audio:${params.key}` : "tab";

interface Rows {
  order: string[];
  /** Every code the rows took, so a reel dropped from the window is not appended again. */
  seen: Set<string>;
  by: Map<string, ReelView>;
}
/** The rows kept around the reel shown; older ones are dropped from the front. */
const WINDOW = 60;
/**
 * Each pager's rows for the session: append only, so the reel shown never moves. Past `WINDOW`
 * rows, the ones well before the reel shown are dropped; the pager finds its reel by code.
 */
const kept = new Map<string, Rows>();

/**
 * The pager's reels: the source's feed in order, a link's or a tile's reel first. A page loaded
 * again publishes a new list; the rows keep the reels already shown and append the new ones.
 */
export function useReelRows(params: PagerParams): { rows: ReelView[]; status: string; complete: boolean } {
  const { known } = useData();
  const feed = useFeed<ReelView>(REELS_FEEDS.reels, feedKeyOf(params), params.context);
  const seedCode = params.source === "code" || params.source === "grid" ? params.code ?? null : null;
  const post = useFeed<never, PostView>(FEEDS.post, params.source === "code" ? seedCode : null, params.context);
  const key = placeKey(params);
  const rows = useMemo(() => {
    let entry = kept.get(key);
    if (!entry) {
      entry = { order: [], seen: new Set(), by: new Map() };
      kept.set(key, entry);
      if (kept.size > 12) kept.delete(kept.keys().next().value!);
    }
    const { order, seen, by } = entry;
    if (seedCode) {
      const fromPost = post.value && post.value.code === seedCode ? post.value : null;
      const seed = fromPost ? asReel(fromPost) : known.post(seedCode) ? asReel(known.post(seedCode)!) : known.tile(seedCode) ? tileReel(known.tile(seedCode)!) : null;
      const have = by.get(seedCode);
      if (seed && (!have || (!videoOf(have) && videoOf(seed)))) by.set(seedCode, seed);
      if (seed && !seen.has(seedCode)) { order.unshift(seedCode); seen.add(seedCode); }
    }
    const codes = feed.items.map(reel => reel.code);
    // A profile's reels: once its list names the tapped reel, the list's order wins, so the
    // reels before it show above it as on the profile.
    if (params.source === "grid" && seedCode && order.length <= 1 && codes.includes(seedCode)) { order.splice(0, order.length); seen.clear(); }
    for (const reel of feed.items) {
      if (!seen.has(reel.code)) { order.push(reel.code); seen.add(reel.code); by.set(reel.code, reel); }
      else if (by.has(reel.code)) by.set(reel.code, reel);
    }
    const place = placeOf(params);
    const at = place ? order.indexOf(place) : -1;
    if (order.length > WINDOW && at > WINDOW / 2) {
      for (const code of order.splice(0, at - WINDOW / 2)) by.delete(code);
    }
    return order.map(code => by.get(code)).filter((reel): reel is ReelView => !!reel);
  }, [key, feed.items, post.value, seedCode, params.source, known]);
  return { rows, status: feed.status, complete: feed.complete };
}

// ---- Writes ---------------------------------------------------------------------------------

/** `unknown`: clicked, but Instagram's answer did not come; it shows as asked and is not taken. */
type Phase = "pending" | "done" | "unknown" | "failed";
const writes = new Map<string, { on: boolean; phase: Phase }>();
const writeListeners = new Set<() => void>();
const putWrite = (key: string, entry: { on: boolean; phase: Phase }) => {
  writes.set(key, entry);
  for (const listener of writeListeners) listener();
};
const subscribeWrites = (listener: () => void) => { writeListeners.add(listener); return () => { writeListeners.delete(listener); }; };

const VERBS: Record<WriteAction, [string, string]> = { like: ["like", "unlike"], save: ["save", "unsave"], follow: ["follow", "unfollow"] };
const writeKey = (action: WriteAction, target: string) => `${action}:${target.toLowerCase()}`;

/** What a write shows now: the person's own, else the one Instagram took, else the copy's `value`. */
export function shownWrite(action: WriteAction, target: string, value: boolean): boolean {
  const entry = writes.get(writeKey(action, target));
  return entry && entry.phase !== "failed" ? entry.on : takenOf(action, target) ?? value;
}

/**
 * A like, save or follow from the pager. It shows at once; the page goes to the reel (where
 * Instagram's own control proves it), the data layer's write clicks it, and a failure rolls back
 * with a notice. A write Instagram confirmed stays for the session, over the feed's older copy;
 * one whose answer did not come shows as asked with a quiet notice and is never taken.
 */
export function writeReel(actions: Actions, input: { action: WriteAction; target: string; id?: string | null; on: boolean; code: string; context: string }) {
  const { action, target, on, code, context } = input;
  const key = writeKey(action, target);
  putWrite(key, { on, phase: "pending" });
  void ensureReel(context, code)
    .then(ok => (ok ? actions.write({ action, target, id: input.id ?? null, on, context }) : "failed" as const))
    .then(outcome => {
      if (writes.get(key)?.on !== on) return;
      if (outcome === "failed" || outcome === "dry-run") {
        putWrite(key, { on, phase: "failed" });
        say(outcome === "dry-run" ? "Dry run: nothing was changed." : `Couldn't ${VERBS[action][on ? 0 : 1]}. Try again.`);
      } else if (outcome === "unknown") {
        // Never recorded as done: it shows as asked only while this pager's entry lives.
        putWrite(key, { on, phase: "unknown" });
        say("Instagram didn't confirm. Check the post on the website.");
      } else {
        setTaken(action, target, on);
        putWrite(key, { on, phase: "done" });
      }
    });
}

/** A write's state for a control: what it shows, the copy's value, and `set`. */
export function useReelWrite(action: WriteAction, target: string, id: string | null | undefined, value: boolean, code: string, context: string) {
  const { actions } = useData();
  const key = writeKey(action, target);
  const read = useCallback(() => writes.get(key), [key]);
  const entry = useSyncExternalStore(subscribeWrites, read, read);
  const shown = entry && entry.phase !== "failed" ? entry.on : takenOf(action, target) ?? value;
  const set = useCallback((on: boolean) => writeReel(actions, { action, target, id, on, code, context }), [actions, action, target, id, code, context]);
  return { shown, busy: entry?.phase === "pending", set };
}

/** "1,234" as Instagram shortens it: 1,234 · 12.3K · 1.2M. */
export function short(count: number | null | undefined): string | null {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) return null;
  if (count < 10_000) return count.toLocaleString("en-US");
  if (count < 1_000_000) return `${(count / 1000).toFixed(count < 100_000 ? 1 : 0).replace(/\.0$/, "")}K`;
  return `${(count / 1_000_000).toFixed(count < 100_000_000 ? 1 : 0).replace(/\.0$/, "")}M`;
}

/** A count moved by the person's own write: +1 when it shows on and the copy says off. */
export function moved(text: string | null, count: number | null, shown: boolean, was: boolean): string | null {
  if (shown === was) return text ?? short(count);
  if (count === null) return text;
  return short(Math.max(0, count + (shown ? 1 : -1)));
}
