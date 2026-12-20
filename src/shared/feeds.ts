/**
 * The feeds the page module publishes and the keys both sides compute: the page module from
 * Instagram's request or page, the data layer from the screen's route. Pure, no UI framework.
 */

export const FEEDS = {
  /** Home's posts, keyed by the feed variant (`HOME_KEYS`). */
  home: "home",
  /** The story tray above Home. */
  stories: "stories",
  /** Stories with their items (`StoryReel`), keyed by `reelKey`, for the native viewer (decision-0020). */
  storyMedia: "stories.media",
  /** One post, keyed by its shortcode. */
  post: "post",
  /** A post's comments, keyed by its shortcode. */
  comments: "comments",
  /** A post's comment count as Instagram's comments answer gives it, keyed by its shortcode. */
  commentCount: "comments.count",
  /** A profile's header, keyed by `profileKey`. */
  profile: "profile",
  preview: "public.profile",
  /** A grid of posts, keyed by `gridKey`: a profile section, Explore or a keyword. */
  grid: "grid",
  /** Followers or following, keyed by `peopleKey`. */
  people: "people",
  /** Search suggestions (accounts and hashtags), keyed by `normQuery`. */
  search: "search",
  /** Notifications. */
  activity: "activity",
  /** The inbox's chats, read from the page. */
  threads: "threads",
  /** A chat's messages, keyed by its thread id, read from the page. */
  messages: "messages",
  /** A chat's header, keyed by its thread id, read from the page. */
  thread: "thread",
  /** The account the page shows: `{ user, avatar }`, or false signed out. */
  session: "session",
  /** Instagram's answers to writes, newest last (see `src/page/mutations.ts`). */
  mutations: "mutations",
  /** The unread counts the page shows or was told (`Badges`), for the notifications (decision-0015). */
  badges: "badges",
} as const;
export type FeedName = (typeof FEEDS)[keyof typeof FEEDS];

/** The Home feed variants, as Instagram's `?variant=` names them; For you has none. */
export const HOME_KEYS = ["foryou", "following", "favorites"] as const;
export type HomeKey = (typeof HOME_KEYS)[number];

/** Rows the page module keeps per list feed, within the SDK's 200,000 bytes per publish. */
export const POSTS_MAX = 150;
export const ROWS_MAX = 150;
/** A chat's messages, which are small: earlier ones load as the person scrolls up. */
export const MESSAGES_MAX = 300;
export const MUTATIONS_MAX = 20;
/** Story reels the viewer keeps (`stories.media`): the ones around the story shown. */
export const STORY_MEDIA_MAX = 40;

/** The Home key of a URL's `variant`. */
export function homeKey(variant: string | null | undefined): HomeKey {
  return variant === "following" || variant === "favorites" ? variant : "foryou";
}

/** A search query as a key: trimmed, white space collapsed, lower case. */
export const normQuery = (query: string) => query.trim().replace(/\s+/g, " ").toLowerCase().slice(0, 100);

/** A profile key: the username in lower case. */
export const previewSlot = (user: string) => String(parseInt(hash(user.toLowerCase()), 36) % 20);

export const profileKey = (user: string) => user.toLowerCase();

export type GridSection = "posts" | "reels" | "tagged" | "saved";

/** The `grid` key of a profile section, Explore, a keyword search or a hashtag. */
export function gridKey(target: { user: string; section?: GridSection } | { explore: true } | { query: string } | { tag: string }): string {
  if ("explore" in target) return "explore";
  if ("query" in target) return `q:${normQuery(target.query)}`;
  if ("tag" in target) return `tag:${normQuery(target.tag.replace(/^#/, ""))}`;
  return `${target.section ?? "posts"}:${profileKey(target.user)}`;
}

/** The `people` key of a followers or following list. */
export const peopleKey = (which: "followers" | "following", user: string) => `${which}:${profileKey(user)}`;

/**
 * The keys of the page at `href` for each keyed feed it fills, or null when the page fills none.
 * The page module publishes under these keys and the data layer opens the same ones.
 */
export function pageKeys(href: string): { feed: FeedName; key: string }[] {
  let url: URL;
  try { url = new URL(href); } catch { return []; }
  const path = url.pathname.replace(/\/+$/, "/");
  const parts = path.split("/").filter(Boolean);
  if (path === "/") return [{ feed: FEEDS.home, key: homeKey(url.searchParams.get("variant")) }];
  if (parts[0] === "explore") {
    if (parts.length === 1) return [{ feed: FEEDS.grid, key: gridKey({ explore: true }) }];
    if (parts[1] === "tags" && parts[2]) return [{ feed: FEEDS.grid, key: gridKey({ tag: safeDecode(parts[2]) }) }];
    if (parts[1] === "search" && parts[2] === "keyword") {
      const q = url.searchParams.get("q") ?? "";
      return [{ feed: FEEDS.grid, key: q.startsWith("#") ? gridKey({ tag: q }) : gridKey({ query: q }) }];
    }
    return [];
  }
  if (parts[0] === "direct" && parts[1] === "t" && parts[2]) return [{ feed: FEEDS.messages, key: parts[2] }, { feed: FEEDS.thread, key: parts[2] }];
  const post = /^(?:[A-Za-z0-9._]{1,30}\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,60})(\/comments)?$/.exec(parts.join("/"));
  if (post) return post[2] ? [{ feed: FEEDS.comments, key: post[1] }] : [{ feed: FEEDS.post, key: post[1] }, { feed: FEEDS.comments, key: post[1] }];
  if (parts.length >= 1 && /^[A-Za-z0-9._]{1,30}$/.test(parts[0])) {
    const user = parts[0];
    if (parts[1] === "followers" || parts[1] === "following") return [{ feed: FEEDS.people, key: peopleKey(parts[1], user) }];
    const section: GridSection = parts[1] === "reels" ? "reels" : parts[1] === "tagged" ? "tagged" : parts[1] === "saved" ? "saved" : "posts";
    if (parts.length === 1 || (parts.length === 2 && section !== "posts")) {
      return [{ feed: FEEDS.profile, key: profileKey(user) }, { feed: FEEDS.grid, key: gridKey({ user, section }) }];
    }
  }
  return [];
}

function safeDecode(value: string): string {
  try { return decodeURIComponent(value); } catch { return value; }
}

const WATCH_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

/** A watch id for a feed, key and context: plain when the SDK accepts it, else with a hash of the key. */
export function watchId(name: string, key?: string, context?: string): string {
  const prefix = context && context !== "primary" ? `${context}.${name}` : name;
  if (key === undefined) return prefix;
  const plain = `${prefix}:${key}`;
  return WATCH_ID.test(plain) ? plain : `${prefix}:h${hash(key)}`;
}

/** FNV-1a, 32 bits, base 36. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** The session feed's value: the account Instagram shows, false signed out. */
export type SessionValue = { user: string; avatar: string | null; id?: string } | false;

/** One answer of Instagram to a write, as the `mutations` feed and `act` keep it. */
export interface Mutation {
  requested?: boolean;
  /** What the write did. */
  action: "like" | "save" | "follow" | "comment";
  /** The direction: true likes, saves or follows; false undoes it. A comment is always true. */
  on: boolean;
  /** The media or user id the answer names, when it names one. */
  id: string | null;
  ok: boolean;
  status: number;
  at: number;
}

/** A search's suggestions. */
export interface SearchValue {
  query: string;
  people: import("../model.ts").PersonRow[];
  tags: import("../model.ts").TagRow[];
}

/** Where a count came from: the page's navigation badge, or an answer Instagram's page received. */
export type CountSource = "dom" | "api";

/** New activity by kind, from an answer that names the kinds. */
export interface KindCounts { likes: number; comments: number; follows: number; mentions: number }

/**
 * The `badges` value (decision-0015): the unread counts on the page's Notifications and Direct
 * badges, or from the answers that carry them. Counts only, never content; null is not known.
 * Once an answer gave a count, it is used and the badge is not.
 */
export interface Badges {
  activity: number | null;
  activityFrom: CountSource | null;
  /** By kind, when the answer named them. */
  kinds: KindCounts | null;
  dm: number | null;
  dmFrom: CountSource | null;
}
