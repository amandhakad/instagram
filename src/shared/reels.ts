/**
 * The native Reels (decision-0018): the feeds the page module publishes from Instagram's clips
 * answers and the keys both sides compute. Pure, no UI framework.
 */
import type { PostView } from "../model.ts";
import type { AudioInfo } from "./music.ts";
import { profileKey } from "./feeds.ts";

export const REELS_FEEDS = {
  /** Reels in the order the website would show them, keyed by `reelsKey`. */
  reels: "reels",
  /** The header of an audio page, keyed by the audio id. */
  audio: "reels.audio",
} as const;

/** Reels the page module keeps per key: the pager recycles three videos, the rest are rows. */
export const REELS_MAX = 40;

/** A reel: the post, plus what the pager's chrome shows that a post card does not. */
export interface ReelView extends PostView {
  /** Whether the account follows the reel's author; null when the answer did not say. */
  following: boolean | null;
  /** Exact counts, so a like or a comment can move them by one. */
  likeCount: number | null;
  commentCount: number | null;
  /** "1.2M" plays, when the answer gave them. */
  plays: string | null;
  /** A WebVTT captions file, when the answer gave one. UNCONFIRMED: where Instagram puts it. */
  captions: string | null;
}

/** The header of an audio page (`/reels/audio/<id>/`). */
export interface AudioPageValue {
  id: string;
  audio: AudioInfo | null;
  /** "551K reels", as Instagram counts them, when the answer gave it. */
  reels: string | null;
}

export type ReelsSource =
  | { kind: "tab" }
  | { kind: "user"; user: string }
  | { kind: "audio"; id: string };

/** The `reels` key of a source: `tab`, `user:<name>` or `audio:<id>`. */
export function reelsKey(source: ReelsSource): string {
  if (source.kind === "user") return `user:${profileKey(source.user)}`;
  if (source.kind === "audio") return `audio:${source.id}`;
  return "tab";
}

/** The audio id of an audio page's path, or null. */
export const audioIdOf = (path: string): string | null => /^\/reels\/audio\/(\d{1,30})\/?$/.exec(path)?.[1] ?? null;

/** The profile whose reels a path shows (`/<user>/reels/`), or null. */
export const reelsUserOf = (path: string): string | null => /^\/([A-Za-z0-9._]{1,30})\/reels\/?$/.exec(path)?.[1] ?? null;

/** Whether a path is the Reels tab's own page (`/reels/` or `/reels/<code>/`). */
export const isReelsTabPath = (path: string) => /^\/reels(\/[A-Za-z0-9_-]{5,60})?\/?$/.test(path) && !path.startsWith("/reels/audio");
