/**
 * Instagram's responses as the applet's records. Pure functions of parsed JSON: nothing here reads
 * the page, so the tests feed them constructed responses. Instagram's web client reads its private
 * API (`/api/v1/…`) and GraphQL (`/graphql/query`, `/api/graphql`); the GraphQL answers wrap the
 * same v1 objects under `xdt_…` keys, so one media normalizer serves both. Shapes not yet seen on
 * a device are marked "unconfirmed" in `.specs/current.md`; an unknown shape yields nothing, and
 * the page's DOM stays the source for that page.
 */
import { hash } from "../shared/feeds.ts";
import { audioOf } from "./audio.ts";
import {
  ORIGIN, ago, imageUrl, preferredAvatar, safeLink, validCode, validUser, videoUrl,
  type ActivityRow, type CommentView, type GridItem, type MediaItem, type PersonRow, type PostView, type ProfileHeader,
  type StoryItem, type StoryReel, type StoryRing, type TagRow, type TextPart,
} from "../model.ts";

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const objectAt = (value: unknown, key: string): Json | null => (isObject(value) && isObject(value[key]) ? value[key] as Json : null);
const arrayAt = (value: unknown, key: string): unknown[] => (isObject(value) && Array.isArray(value[key]) ? value[key] as unknown[] : []);
const stringAt = (value: unknown, key: string): string | null => {
  const found = isObject(value) ? value[key] : undefined;
  return typeof found === "string" ? found : typeof found === "number" ? String(found) : null;
};
/**
 * An Instagram id (a media `pk`, a user `pk`, a comment `pk`) as a string of digits. Numbers above
 * `Number.MAX_SAFE_INTEGER` lost digits in `JSON.parse` and are no id: `parseBody` quotes such
 * numbers before parsing, so they arrive as strings. A `<media>_<owner>` id gives its media part.
 */
export function idAt(value: unknown, ...keys: string[]): string | null {
  if (!isObject(value)) return null;
  for (const key of keys) {
    const found = value[key];
    if (typeof found === "string" && /^\d{1,30}(_\d{1,30})?$/.test(found)) return found.split("_")[0]!;
    if (typeof found === "number" && Number.isSafeInteger(found) && found > 0) return String(found);
  }
  return null;
}
const numberAt = (value: unknown, key: string): number | null => {
  const found = isObject(value) ? value[key] : undefined;
  return typeof found === "number" && Number.isFinite(found) ? found : null;
};
const boolAt = (value: unknown, key: string): boolean => isObject(value) && value[key] === true;
const text = (value: string | null | undefined, limit = 300) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);

// ---- Envelopes --------------------------------------------------------------------------------

/** The kind of Instagram endpoint a tapped URL is, or null for any other URL. */
export type Endpoint =
  | { api: "graphql" }
  | { api: "v1"; path: string; params: URLSearchParams };

/** The substrings the tap listens for. */
export const PATTERNS = ["/api/v1/", "/api/graphql", "/graphql/query", "/web/comments/"];

export function endpointOf(href: string): Endpoint | null {
  let url: URL;
  try { url = new URL(href, ORIGIN); } catch { return null; }
  if (!/(^|\.)instagram\.com$/.test(url.hostname)) return null;
  if (url.pathname === "/api/graphql" || url.pathname.startsWith("/api/graphql/") || url.pathname.startsWith("/graphql/query")) return { api: "graphql" };
  if (url.pathname.startsWith("/web/comments/")) return { api: "v1", path: url.pathname.replace(/\/?$/, "/"), params: url.searchParams };
  const v1 = /^\/api\/v1(\/.*)$/.exec(url.pathname);
  return v1 ? { api: "v1", path: v1[1].replace(/\/?$/, "/"), params: url.searchParams } : null;
}

/**
 * The JSON of a body. Instagram can prefix JSON with `for (;;);`, and GraphQL can stream several
 * JSON documents one per line (deferred fragments); each line is parsed and the documents merged
 * into one `data` object, later keys added to earlier ones.
 */
export function parseBody(body: string): unknown {
  const trimmed = body.replace(/^for \(;;\);/, "").trim();
  if (!trimmed) return null;
  const whole = parseExact(trimmed);
  if (whole !== undefined) return whole;
  let merged: Json | null = null;
  for (const line of trimmed.split(/\n+/)) {
    const doc = parseExact(line);
    if (doc === undefined) continue;
    if (!isObject(doc)) continue;
    if (!merged) { merged = doc; continue; }
    const data = objectAt(doc, "data");
    if (!data) continue;
    const prior = objectAt(merged, "data") ?? {};
    // A later chunk can include the same connection, even just its final
    // page_info. Keep the earlier edges. The feed deduplicates by media code.
    for (const name of Object.keys(data)) {
      if (name !== "xdt_api__v1__feed__timeline__connection" && !/^xdt_api__v1__clips__/.test(name)) continue;
      const previous = objectAt(prior, name);
      const next = objectAt(data, name);
      if (!previous || !next || !Array.isArray(previous.edges)) continue;
      for (const edge of arrayAt(next, "edges")) previous.edges.push(edge);
      data[name] = { ...previous, ...next, edges: previous.edges };
    }
    merged.data = { ...prior, ...data };
  }
  return merged;
}

/** Integers in value position that JSON numbers cannot hold exactly. */
const BIG = /([:,[]\s*)(-?\d{16,})(?=\s*[,}\]])/g;

/**
 * `JSON.parse` that keeps 16-digit and longer ids exact: such an integer past
 * `Number.MAX_SAFE_INTEGER` is quoted first. A match inside a string would break the JSON, so a
 * text that then fails to parse is parsed as it came. Undefined when it is no JSON.
 */
function parseExact(text: string): unknown {
  if (BIG.test(text)) {
    BIG.lastIndex = 0;
    const quoted = text.replace(BIG, (whole, lead: string, digits: string) => (Number.isSafeInteger(Number(digits)) ? whole : `${lead}"${digits}"`));
    try { return JSON.parse(quoted); } catch { /* as it came, below */ }
  }
  BIG.lastIndex = 0;
  try { return JSON.parse(text); } catch { return undefined; }
}

/** The top-level keys of a GraphQL answer's `data`, by which the page module tells the query. */
export const graphqlRoots = (json: unknown): Json => objectAt(json, "data") ?? {};

/**
 * The GraphQL answers Instagram rendered into the document's JSON scripts with the page, as one
 * answer: `{ data: { <name>: <root> } }` for each of `names` found, or null. The page then shows
 * its first rows before its first request. Only scripts that name one of `names` are parsed, and
 * the walk is bounded.
 */
export function embeddedAnswer(texts: Iterable<string>, names: readonly string[]): { data: Json } | null {
  const data: Json = {};
  let found = 0;
  let left = 200_000;
  const walk = (value: unknown, depth: number) => {
    if (depth > 40 || value === null || typeof value !== "object") return;
    for (const key in value) {
      if (--left < 0 || found === names.length) break;
      const child = (value as Json)[key];
      if (names.includes(key) && isObject(child)) {
        // An empty preload placeholder must not hide a later populated timeline.
        if (key === "xdt_api__v1__feed__timeline__connection" && !nodesOf(child).length) continue;
        if (!(key in data)) { data[key] = child; found++; }
      } else if (child && typeof child === "object") walk(child, depth + 1);
    }
  };
  for (const text of texts) {
    if (left <= 0 || found === names.length) break;
    if (!names.some(name => text.includes(name))) continue;
    walk(parseExact(text.trim()), 0);
  }
  return Object.keys(data).length ? { data } : null;
}

/** The nodes of a GraphQL connection (`edges[].node`), or its `items`. */
export function nodesOf(connection: unknown): unknown[] {
  const edges = arrayAt(connection, "edges");
  if (edges.length) return edges.map(edge => (isObject(edge) ? edge.node : null)).filter(Boolean);
  return arrayAt(connection, "items");
}

/** Whether a connection or v1 page says more follows. */
export function hasMore(page: unknown): boolean | null {
  const info = objectAt(page, "page_info");
  if (info && typeof info.has_next_page === "boolean") return info.has_next_page;
  for (const key of ["more_available", "has_more", "has_more_comments", "big_list"]) {
    if (isObject(page) && typeof page[key] === "boolean") return page[key] as boolean;
  }
  if (isObject(page) && "next_max_id" in page) return page.next_max_id != null && page.next_max_id !== "";
  return null;
}

// ---- Numbers and time --------------------------------------------------------------------------

/** A count as Instagram's app shows it: 999, 9,999, 12.3K, 1.2M. */
export function compact(value: number | null): string | null {
  if (value === null || value < 0) return null;
  if (value < 10_000) return value.toLocaleString("en-US");
  if (value < 1_000_000) return `${trim(value / 1000)}K`;
  if (value < 1_000_000_000) return `${trim(value / 1_000_000)}M`;
  return `${trim(value / 1_000_000_000)}B`;
}
const trim = (value: number) => (value >= 100 ? Math.floor(value).toString() : (Math.floor(value * 10) / 10).toString());

/** A Unix time (seconds, or microseconds as the news inbox sends) as ISO and Instagram's short age. */
export function timeOf(seconds: number | null, now = Date.now()): { time: string | null; dateTime: string | null } {
  if (seconds === null || seconds <= 0) return { time: null, dateTime: null };
  const ms = seconds > 1e14 ? seconds / 1000 : seconds > 1e11 ? seconds : seconds * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return { time: null, dateTime: null };
  return { time: ago(ms, now), dateTime: date.toISOString() };
}

export { ago };

// ---- Text -------------------------------------------------------------------------------------

/** Caption or comment text with its mentions, hashtags and links as parts. */
export function partsOf(value: string | null | undefined, limit = 4000): TextPart[] {
  const source = (value ?? "").slice(0, limit);
  if (!source) return [];
  const parts: TextPart[] = [];
  const pattern = /(@[A-Za-z0-9._]{1,30})|(#[\p{L}\p{N}_]{1,100})|(https?:\/\/[^\s]+)/gu;
  let at = 0;
  for (const match of source.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > at) parts.push({ text: source.slice(at, index) });
    const [whole, mention, tag, link] = match;
    const href = mention && validUser(mention.slice(1)) ? `${ORIGIN}/${mention.slice(1)}/`
      : tag ? `${ORIGIN}/explore/search/keyword/?q=${encodeURIComponent(tag)}`
      : link ? safeLink(link) ?? undefined : undefined;
    parts.push(href ? { text: whole, href } : { text: whole });
    at = index + whole.length;
  }
  if (at < source.length) parts.push({ text: source.slice(at) });
  return parts;
}

// ---- Media ------------------------------------------------------------------------------------

/** The best image candidate: the smallest one at least `width` wide, else the largest. */
export function bestImage(media: unknown, width = 1080): { src: string; width: number | null; height: number | null } | null {
  const candidates = arrayAt(objectAt(media, "image_versions2"), "candidates")
    .map(candidate => ({ src: imageUrl(stringAt(candidate, "url")), width: numberAt(candidate, "width"), height: numberAt(candidate, "height") }))
    .filter((candidate): candidate is { src: string; width: number | null; height: number | null } => candidate.src !== null);
  if (!candidates.length) {
    const display = imageUrl(stringAt(media, "display_url") ?? stringAt(media, "thumbnail_src"));
    return display ? { src: display, width: numberAt(objectAt(media, "dimensions"), "width"), height: numberAt(objectAt(media, "dimensions"), "height") } : null;
  }
  const sorted = candidates.slice().sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return sorted.find(candidate => (candidate.width ?? 0) >= width) ?? sorted[sorted.length - 1];
}

/** Prefer the largest rendition within budget, then the smallest above it. */
export function bestVideo(media: unknown, budget = 720): string | null {
  let fallback: string | null = null;
  let best: string | undefined;
  let edge = Infinity;
  for (const version of arrayAt(media, "video_versions")) {
    const url = videoUrl(stringAt(version, "url"));
    if (!url) continue;
    fallback ??= url;
    const size = Math.min(numberAt(version, "width") ?? 0, numberAt(version, "height") ?? 0);
    if (size <= 0) continue;
    if (edge > budget ? size < edge : size <= budget && size > edge) {
      best = url;
      edge = size;
      if (edge === budget) break;
    }
  }
  return best ?? fallback ?? videoUrl(stringAt(media, "video_url"));
}

const isVideo = (media: unknown) => numberAt(media, "media_type") === 2 || boolAt(media, "is_video") || arrayAt(media, "video_versions").length > 0;

/** One slide. */
export function slideOf(media: unknown, edge = 720): MediaItem | null {
  const image = bestImage(media);
  const video = isVideo(media) ? bestVideo(media, edge) : null;
  if (!image && !video) return null;
  return {
    kind: isVideo(media) ? "video" : "image",
    src: image?.src ?? null,
    video,
    width: numberAt(media, "original_width") ?? image?.width ?? null,
    height: numberAt(media, "original_height") ?? image?.height ?? null,
    alt: text(stringAt(media, "accessibility_caption"), 300),
  };
}

const countOf = (value: unknown, ...keys: string[]): number | null => {
  for (const key of keys) {
    const found = numberAt(objectAt(value, key), "count");
    if (found !== null) return found;
  }
  return null;
};

/**
 * A media node of the older GraphQL shape (`edge_owner_to_timeline_media` of `web_profile_info`):
 * `shortcode`, `owner`, `display_url` and `edge_…` counts, in the v1 shape the normalizers read.
 */
function fromLegacy(node: Json): Json {
  const caption = stringAt(objectAt(arrayAt(objectAt(node, "edge_media_to_caption"), "edges")[0], "node"), "text");
  const children = arrayAt(objectAt(node, "edge_sidecar_to_children"), "edges").map(edge => objectAt(edge, "node")).filter(isObject);
  const media = (item: Json): Json => ({
    ...item,
    media_type: boolAt(item, "is_video") ? 2 : 1,
    original_width: numberAt(objectAt(item, "dimensions"), "width"),
    original_height: numberAt(objectAt(item, "dimensions"), "height"),
  });
  return {
    ...media(node),
    code: node.shortcode,
    user: objectAt(node, "owner"),
    media_type: children.length ? 8 : boolAt(node, "is_video") ? 2 : 1,
    carousel_media: children.map(media),
    like_count: countOf(node, "edge_media_preview_like", "edge_liked_by"),
    comment_count: countOf(node, "edge_media_to_comment", "edge_media_preview_comment"),
    caption: caption ? { text: caption } : null,
    taken_at: numberAt(node, "taken_at_timestamp"),
    play_count: numberAt(node, "video_view_count"),
    has_liked: boolAt(node, "viewer_has_liked"),
    has_viewer_saved: boolAt(node, "viewer_has_saved"),
  };
}

/** The media object of a feed node: a timeline node wraps it as `media`, a saved item likewise. */
export function mediaOfNode(node: unknown): Json | null {
  if (!isObject(node)) return null;
  if (validCode(node.code) && (isObject(node.user) || isObject(node.owner))) return node;
  if (node.code === undefined && validCode(node.shortcode) && isObject(node.owner)) return fromLegacy(node);
  for (const key of ["media", "media_or_ad"]) {
    const inner = objectAt(node, key);
    if (inner && validCode(inner.code)) return inner;
  }
  return null;
}

const kindOf = (media: unknown): "post" | "reel" =>
  stringAt(media, "product_type") === "clips" || stringAt(media, "product_type") === "igtv" ? "reel" : "post";

/** A v1 media object as a post. Ads, which carry no shortcode, and unknown shapes give null. */
export function postOf(raw: unknown, now = Date.now(), edge = 720): PostView | null {
  const media = mediaOfNode(raw);
  if (!media) return null;
  const code = media.code as string;
  const owner = objectAt(media, "user") ?? objectAt(media, "owner");
  const user = stringAt(owner, "username");
  if (!validUser(user)) return null;
  if (isObject(media.injected) || stringAt(media, "ad_id")) return null;
  const reposter = stringAt(objectAt(objectAt(media, "repost_info"), "reposter"), "username");
  const slides = arrayAt(media, "carousel_media").map(item => slideOf(item, edge)).filter((slide): slide is MediaItem => slide !== null);
  const own = slides.length ? slides : [slideOf(media, edge)].filter((slide): slide is MediaItem => slide !== null);
  const kind = kindOf(media);
  const video = own[0]?.kind === "video";
  const caption = objectAt(media, "caption");
  const location = objectAt(media, "location");
  const music = objectAt(objectAt(objectAt(media, "clips_metadata"), "music_info"), "music_asset_info");
  const audio = music ? `${text(stringAt(music, "display_artist"), 60)} · ${text(stringAt(music, "title"), 60)}` : null;
  const original = objectAt(objectAt(media, "clips_metadata"), "original_sound_info") ? "Original audio" : null;
  const hidden = boolAt(media, "like_and_view_counts_disabled");
  const comments = numberAt(media, "comment_count");
  const pictures = [owner, objectAt(media, "owner"), objectAt(caption, "user")]
    .filter((person, index, all) => person && all.indexOf(person) === index && stringAt(person, "username") === user)
    .flatMap(person => [stringAt(person, "profile_pic_url"), stringAt(person, "profile_pic_url_hd"),
      stringAt(objectAt(person, "hd_profile_pic_url_info"), "url"),
      ...arrayAt(person, "hd_profile_pic_versions").slice(0, 4).map(item => stringAt(item, "url"))])
    .map(imageUrl);
  const avatar = preferredAvatar(...pictures);
  const alternateAvatar = pictures.find(src => src && src !== avatar);
  const taken = numberAt(media, "taken_at") ?? numberAt(media, "taken_at_timestamp");
  return {
    id: idAt(media, "id", "pk_id", "strong_id__", "pk"),
    media: own.slice(0, 20),
    following: boolAt(objectAt(owner, "friendship_status"), "following") || boolAt(owner, "followed_by_viewer"),
    code,
    url: `${ORIGIN}/${kind === "reel" ? "reel" : "p"}/${code}/`,
    kind,
    user,
    avatar, ...(alternateAvatar ? { alternateAvatar } : {}),
    verified: boolAt(owner, "is_verified"),
    subtitle: location ? text(stringAt(location, "name"), 80) || null : audio ?? original,
    audio: audioOf(media),
    subtitleUrl: location && stringAt(location, "pk") ? `${ORIGIN}/explore/locations/${stringAt(location, "pk")}/` : null,
    suggested: boolAt(media, "is_suggested") || boolAt(raw, "is_suggested"),
    sponsored: boolAt(media, "is_sponsored") || boolAt(media, "is_ad"),
    ...(validUser(reposter) ? { repostedBy: reposter } : {}),
    images: own.filter(slide => slide.src).map(slide => ({ src: slide.src!, alt: slide.alt })),
    slides: Math.max(1, own.length, numberAt(media, "carousel_media_count") ?? 0),
    video,
    poster: video ? own[0]?.src ?? null : null,
    likes: hidden ? null : compact(numberAt(media, "like_count")),
    comments: boolAt(media, "comments_disabled") ? null : compact(comments),
    reposts: null,
    shares: null,
    liked: boolAt(media, "has_liked"),
    saved: boolAt(media, "has_viewer_saved") || arrayAt(media, "saved_collection_ids").length > 0,
    caption: partsOf(stringAt(caption, "text")),
    excerpt: false,
    ...timeOf(taken, now),
    allComments: comments && comments > 2 ? { text: `View all ${compact(comments)} comments`, url: `${ORIGIN}/p/${code}/comments/` } : null,
  };
}

/** A v1 media object as a grid tile. */
export function gridItemOf(raw: unknown): GridItem | null {
  const media = mediaOfNode(raw);
  if (!media) return null;
  // There is no sponsorship label on a grid tile.
  if (isObject(media.injected) || stringAt(media, "ad_id") || boolAt(media, "is_sponsored") || boolAt(media, "is_ad")) return null;
  const code = media.code as string;
  const kind = kindOf(media);
  const cover = bestImage(media, 360) ?? bestImage(arrayAt(media, "carousel_media")[0], 360);
  const views = numberAt(media, "play_count") ?? numberAt(media, "ig_play_count") ?? numberAt(media, "view_count");
  return {
    code,
    url: `${ORIGIN}/${kind === "reel" ? "reel" : "p"}/${code}/`,
    kind,
    src: cover?.src ?? null,
    alt: text(stringAt(media, "accessibility_caption"), 300),
    carousel: numberAt(media, "media_type") === 8 || arrayAt(media, "carousel_media").length > 1,
    video: isVideo(media),
    views: kind === "reel" ? compact(views) : null,
  };
}

/**
 * Every media object inside an answer whose shape varies, such as Explore's sections and keyword
 * results: a depth-first walk that keeps objects with a shortcode and an owner, in order, each once.
 */
export function collectMedia(json: unknown, max = 300): Json[] {
  const found: Json[] = [];
  const seen = new Set<string>();
  const walk = (value: unknown, depth: number) => {
    if (found.length >= max || depth > 14) return;
    if (Array.isArray(value)) { for (const item of value) walk(item, depth + 1); return; }
    if (!isObject(value)) return;
    const media = validCode(value.code) && (isObject(value.user) || isObject(value.owner)) ? value : null;
    if (media) {
      if (!seen.has(media.code as string)) { seen.add(media.code as string); found.push(media); }
      return;
    }
    for (const key of Object.keys(value)) walk(value[key], depth + 1);
  };
  walk(json, 0);
  return found;
}

// ---- Stories ----------------------------------------------------------------------------------

/** The story tray (`reels_tray`), in Instagram's order. */
export function storiesOf(json: unknown, me: string | null, meId: string | null = null, identify?: (id: string) => void): StoryRing[] {
  const tray = arrayAt(json, "tray").length ? arrayAt(json, "tray") : arrayAt(objectAt(graphqlRoots(json), "xdt_api__v1__feed__reels_tray"), "tray");
  const rings: StoryRing[] = [];
  for (const reel of tray) {
    const owner = objectAt(reel, "user") ?? objectAt(reel, "owner");
    const user = stringAt(owner, "username");
    if (!validUser(user)) continue;
    const ownerId = idAt(owner, "pk", "id");
    if (ownerId && user.toLowerCase() === me?.toLowerCase()) identify?.(ownerId);
    const latest = numberAt(reel, "latest_reel_media") ?? 0;
    const seenAt = numberAt(reel, "seen") ?? 0;
    const seen = boolAt(reel, "seen") || (latest > 0 && seenAt >= latest);
    rings.push({
      user,
      avatar: imageUrl(stringAt(owner, "profile_pic_url")),
      seen,
      own: (meId !== null && ownerId === meId) || (me !== null && user.toLowerCase() === me.toLowerCase()),
      label: `Story by ${user}, ${seen ? "seen" : "not seen"}`,
    });
  }
  return rings;
}

/** Items a reel keeps: Instagram allows 100 stories a day; the byte cap trims further. */
const STORY_ITEMS_MAX = 60;

/** One story item of an answer, or null. */
export function storyItemOf(media: unknown): StoryItem | null {
  const id = idAt(media, "pk", "id")?.replace(/_.*$/, "") ?? null;
  const slide = slideOf(media);
  if (!id || !/^\d{1,30}$/.test(id) || !slide) return null;
  return {
    id,
    kind: slide.kind,
    src: slide.src,
    video: slide.video,
    width: slide.width,
    height: slide.height,
    ...(isObject(media) && typeof media.has_liked === "boolean" ? { liked: media.has_liked } : {}),
    taken: numberAt(media, "taken_at"),
    duration: numberAt(media, "video_duration"),
    alt: slide.alt,
  };
}

/** A reel (a user's story or a highlight) with items, or null: tray rows without items are rings only. */
export function reelOf(raw: unknown): StoryReel | null {
  const owner = objectAt(raw, "user") ?? objectAt(raw, "owner");
  const user = stringAt(owner, "username");
  if (!validUser(user)) return null;
  const items = arrayAt(raw, "items").map(storyItemOf).filter((item): item is StoryItem => item !== null).slice(0, STORY_ITEMS_MAX);
  if (!items.length) return null;
  const id = stringAt(raw, "id") ?? "";
  const highlight = /^highlight:(\d{1,30})$/.exec(id);
  return {
    key: highlight ? `highlight:${highlight[1]}` : user.toLowerCase(),
    user,
    avatar: imageUrl(stringAt(owner, "profile_pic_url")),
    title: highlight ? text(stringAt(raw, "title"), 60) || null : null,
    seen: numberAt(raw, "seen"),
    items,
  };
}

/**
 * The reels with items in an answer, wherever they sit: the tray's first rows, `reels_media` (a
 * list, or `reels` as a map), and GraphQL connections of reels. Read from the shape, not the
 * envelope's name, which Instagram changes.
 */
export function reelsOf(json: unknown): StoryReel[] {
  const found = new Map<string, StoryReel>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 7 || value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (Array.isArray((value as Json).items) && (objectAt(value, "user") ?? objectAt(value, "owner"))) {
      const reel = reelOf(value);
      if (reel && !found.has(reel.key)) found.set(reel.key, reel);
      return;
    }
    for (const entry of Object.values(value as Json)) visit(entry, depth + 1);
  };
  visit(json, 0);
  return [...found.values()];
}

// ---- Comments ---------------------------------------------------------------------------------

export function commentOf(raw: unknown, now = Date.now()): CommentView | null {
  const owner = objectAt(raw, "user") ?? objectAt(raw, "owner");
  const user = stringAt(owner, "username");
  const id = idAt(raw, "pk", "id");
  if (!validUser(user) || !id) return null;
  const likes = numberAt(raw, "comment_like_count") ?? numberAt(objectAt(raw, "edge_liked_by"), "count");
  const replies = numberAt(raw, "child_comment_count");
  return {
    id,
    user,
    avatar: imageUrl(stringAt(owner, "profile_pic_url")),
    verified: boolAt(owner, "is_verified"),
    parts: partsOf(stringAt(raw, "text")),
    ...timeOf(numberAt(raw, "created_at"), now),
    likes: likes ? `${compact(likes)} ${likes === 1 ? "like" : "likes"}` : null,
    liked: boolAt(raw, "has_liked_comment"),
    replies: replies ? `View replies (${compact(replies)})` : null,
  };
}

/** A GraphQL root of a post's top-level comments; replies (`child_comments`) are not. */
export const isCommentsRoot = (name: string) => /comments/.test(name) && !/child|repl/.test(name) && !isWriteRoot(name);

/** The comments of a v1 answer (`comments`) or a GraphQL comments connection. */
export function commentsOf(json: unknown, now = Date.now()): { comments: CommentView[]; more: boolean | null; mediaId: string | null; count: number | null } {
  const roots = graphqlRoots(json);
  const connection = Object.keys(roots).find(key => isCommentsRoot(key) && isObject(roots[key]));
  const container = connection ? roots[connection] : json;
  const nested = connection === "comments_media" ? objectAt(container, "comments_connection") : null;
  const page = nested ?? container;
  const raw = connection ? nodesOf(page) : arrayAt(json, "comments");
  const comments = raw.map(comment => commentOf(comment, now)).filter((comment): comment is CommentView => comment !== null);
  const mediaId = idAt(raw[0], "media_id") ?? idAt(page, "media_id") ?? (nested ? idAt(container, "id") : null);
  const count = numberAt(page, "comment_count") ?? numberAt(page, "count") ?? numberAt(json, "comment_count");
  return { comments, more: hasMore(page), mediaId, count };
}

// ---- Profiles ---------------------------------------------------------------------------------

/** A user object of `web_profile_info` or of the newer profile query, as a profile header. */
export function profileOf(raw: unknown, me: string | null, meId: string | null = null): ProfileHeader | null {
  const user = stringAt(raw, "username");
  if (!validUser(user)) return null;
  const count = (graph: string, flat: string) => numberAt(objectAt(raw, graph), "count") ?? numberAt(raw, flat);
  const friendship = objectAt(raw, "friendship_status");
  const following = boolAt(raw, "followed_by_viewer") || boolAt(friendship, "following");
  const requested = boolAt(raw, "requested_by_viewer") || boolAt(friendship, "outgoing_request");
  const followsMe = boolAt(raw, "follows_viewer") || boolAt(friendship, "followed_by");
  const id = idAt(raw, "id", "pk");
  const own = (meId !== null && id === meId) || (me !== null && user.toLowerCase() === me.toLowerCase());
  const links = arrayAt(raw, "bio_links")
    .map(link => ({ text: text(stringAt(link, "title") || stringAt(link, "url"), 80), url: safeLink(stringAt(link, "url")) }))
    .filter((link): link is { text: string; url: string } => link.url !== null);
  const external = safeLink(stringAt(raw, "external_url"));
  if (!links.length && external) links.push({ text: external.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""), url: external });
  const mutual = numberAt(objectAt(raw, "edge_mutual_followed_by"), "count");
  return {
    id,
    user,
    avatar: imageUrl(stringAt(objectAt(raw, "hd_profile_pic_url_info"), "url") ?? stringAt(raw, "profile_pic_url_hd") ?? stringAt(raw, "profile_pic_url")),
    verified: boolAt(raw, "is_verified"),
    name: text(stringAt(raw, "full_name"), 80) || null,
    bio: partsOf(stringAt(raw, "biography"), 600),
    links: links.slice(0, 5),
    posts: compact(count("edge_owner_to_timeline_media", "media_count")),
    followers: compact(count("edge_followed_by", "follower_count")),
    following: compact(count("edge_follow", "following_count")),
    followedBy: mutual ? `Followed by ${compact(mutual)} ${mutual === 1 ? "person" : "people"} you follow` : null,
    follow: own ? null : following ? "Following" : requested ? "Requested" : followsMe ? "Follow Back" : "Follow",
    canMessage: !own,
    own,
    private: boolAt(raw, "is_private"),
  };
}

/** A profile in any answer that carries one: `data.user` (both REST and GraphQL). */
export function profileIn(json: unknown, me: string | null, meId: string | null = null): ProfileHeader | null {
  const data = objectAt(json, "data") ?? (isObject(json) ? json : null);
  const user = objectAt(data, "user");
  // A profile has counts; other answers carry `user` objects too (a viewer, a media owner).
  if (!user || !(objectAt(user, "edge_followed_by") || numberAt(user, "follower_count") !== null)) return null;
  return profileOf(user, me, meId);
}

/** A missing privacy flag is unknown. Never derive public status from a UI default. */
export function publicPreview(json: unknown, header: ProfileHeader, nodes: unknown[]) {
  const data = objectAt(json, "data") ?? (isObject(json) ? json : null);
  const user = objectAt(data, "user");
  if (user?.is_private !== false || header.private) return false;
  const { user: name, avatar, verified, bio, posts, followers, following } = header;
  const profile: ProfileHeader = {
    user: name, avatar, verified, bio, posts, followers, following, name: header.name, links: [],
    private: false, own: false, id: null, follow: null, canMessage: false, followedBy: null,
  };
  const tiles: GridItem[] = [];
  for (const node of nodes.slice(0, 18)) {
    const media = mediaOfNode(node);
    if (!media || (media.is_public !== true && media.audience !== "public") ||
        media.is_paid_partnership || media.is_close_friends || media.is_private ||
        (media.audience && media.audience !== "public")) continue;
    const owner = objectAt(media, "owner") ?? objectAt(media, "user");
    if (!header.id || idAt(owner, "id", "pk") !== header.id) continue;
    const tile = gridItemOf(node);
    if (tile) tiles.push(tile);
  }
  return { profile, tiles };
}

/** The first page of a profile's posts that its `web_profile_info` answer carries, and whether more follow. */
export function profileMedia(json: unknown): { items: unknown[]; more: boolean | null } {
  const data = objectAt(json, "data") ?? (isObject(json) ? json : null);
  const media = objectAt(objectAt(data, "user"), "edge_owner_to_timeline_media");
  return { items: nodesOf(media), more: hasMore(media) };
}

// ---- People -----------------------------------------------------------------------------------

export type Friendship = { following: boolean; requested: boolean; followsMe: boolean };

/** A user row of followers, following or search, with its button text when the status is known. */
export function personOf(raw: unknown, status: Friendship | null, me: string | null): PersonRow | null {
  const inner = objectAt(raw, "user") ?? raw;
  const user = stringAt(inner, "username");
  if (!validUser(user)) return null;
  const friendship = status ?? (objectAt(inner, "friendship_status") ? friendshipOf(objectAt(inner, "friendship_status")) : null);
  const own = me !== null && user.toLowerCase() === me.toLowerCase();
  return {
    id: idAt(inner, "pk", "id"),
    user,
    url: `${ORIGIN}/${user}/`,
    avatar: imageUrl(stringAt(inner, "profile_pic_url")),
    verified: boolAt(inner, "is_verified"),
    name: text(stringAt(inner, "full_name"), 80) || null,
    button: own || !friendship ? null : friendship.following ? "Following" : friendship.requested ? "Requested" : friendship.followsMe ? "Follow Back" : "Follow",
  };
}

export function friendshipOf(raw: unknown): Friendship {
  return { following: boolAt(raw, "following"), requested: boolAt(raw, "outgoing_request"), followsMe: boolAt(raw, "followed_by") };
}

/** Followers or following (`users`), with whether more follow. */
export function peopleOf(json: unknown, me: string | null): { people: PersonRow[]; more: boolean | null } {
  const users = arrayAt(json, "users");
  const raw = users.length ? users : nodesOf(json);
  const people: PersonRow[] = [];
  for (const row of raw) {
    if (boolAt(row, "is_suggested") || boolAt(row, "is_recommended") || boolAt(objectAt(row, "user"), "is_suggested")) continue;
    const person = personOf(row, null, me);
    if (person) people.push(person);
  }
  // A small list can still span two pages. big_list describes its size.
  const next = isObject(json) && json.next_max_id;
  const cursor = typeof next === "string" ? next.length > 0 : typeof next === "number" && next > 0;
  return { people, more: cursor || hasMore(json) };
}

/** `friendships/show_many`: the viewer's status with each user id. */
export function friendshipsOf(json: unknown): Map<string, Friendship> {
  const statuses = objectAt(json, "friendship_statuses") ?? {};
  return new Map(Object.entries(statuses).filter(([, value]) => isObject(value)).map(([id, value]) => [id, friendshipOf(value)]));
}

// ---- Search -----------------------------------------------------------------------------------

/** The search box's suggestions (`topsearch`): accounts and hashtags. */
export function searchOf(json: unknown, me: string | null): { people: PersonRow[]; tags: TagRow[] } {
  const roots = graphqlRoots(json);
  const key = Object.keys(roots).find(name => /topsearch|search/.test(name) && isObject(roots[name]));
  const source = key ? roots[key] : json;
  const people = arrayAt(source, "users").map(row => personOf(row, null, me)).filter((row): row is PersonRow => row !== null);
  const tags = arrayAt(source, "hashtags").map(row => {
    const tag = objectAt(row, "hashtag") ?? (isObject(row) ? row : null);
    const name = stringAt(tag, "name");
    if (!name || !/^[\p{L}\p{N}_]{1,100}$/u.test(name)) return null;
    const count = numberAt(tag, "media_count");
    return { tag: name, posts: count === null ? stringAt(tag, "search_result_subtitle") : `${compact(count)} posts` };
  }).filter((row): row is TagRow => row !== null);
  return { people: people.slice(0, 50), tags: tags.slice(0, 30) };
}

// ---- Activity ---------------------------------------------------------------------------------

const atOf = (seconds: number | null) => (seconds !== null && Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null);

/** The news inbox (`news/inbox`): new stories first under "New", older ones under "Earlier". */
export function activityOf(json: unknown, now = Date.now()): ActivityRow[] {
  const roots = graphqlRoots(json);
  const key = Object.keys(roots).find(name => /news|inbox|activity/.test(name) && isObject(roots[name]));
  const source = key ? roots[key] : json;
  const rows: ActivityRow[] = [];
  const read = (story: unknown, period: string) => {
    const args = objectAt(story, "args");
    if (!args) return;
    const body = text(stringAt(args, "rich_text") ?? stringAt(args, "text"), 600).replace(/\{([^|}]+)\|[^}]*\}/g, "$1");
    if (!body) return;
    const user = stringAt(args, "profile_name");
    const media = arrayAt(args, "media")[0];
    const code = stringAt(media, "shortcode");
    const follow = objectAt(args, "inline_follow");
    // Without a pk, the type, the actor and the time name the row, the same in every answer.
    const id = stringAt(story, "pk") ?? `${stringAt(story, "story_type") ?? numberAt(story, "story_type") ?? ""}:${hash(`${idAt(args, "profile_id") ?? user ?? ""}|${numberAt(args, "timestamp") ?? body}`)}`;
    const parts = partsOf(body, 600);
    // The leading username links to its profile, as the website's row does.
    if (validUser(user) && parts[0] && parts[0].text.startsWith(user) && !parts[0].href) {
      parts.splice(0, 1, { text: user, href: `${ORIGIN}/${user}/` }, ...(parts[0].text.length > user.length ? [{ text: parts[0].text.slice(user.length) }] : []));
    }
    rows.push({
      id,
      period,
      parts,
      user: validUser(user) ? user : null,
      userId: idAt(args, "profile_id"),
      avatar: imageUrl(stringAt(args, "profile_image")),
      thumb: imageUrl(stringAt(media, "image")),
      url: validCode(code) ? `${ORIGIN}/p/${code}/` : validUser(user) ? `${ORIGIN}/${user}/` : null,
      time: timeOf(numberAt(args, "timestamp"), now).time,
      at: atOf(numberAt(args, "timestamp")),
      button: follow ? (boolAt(follow, "following") ? "Following" : boolAt(follow, "outgoing_request") ? "Requested" : "Follow") : null,
    });
  };
  for (const story of arrayAt(source, "new_stories")) read(story, "New");
  for (const story of arrayAt(source, "old_stories")) read(story, "Earlier");
  for (const story of arrayAt(source, "stories")) read(story, "Earlier");
  const seen = new Set<string>();
  return rows.filter(row => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}

// ---- Writes -----------------------------------------------------------------------------------

export interface WriteAnswer {
  action: "like" | "save" | "follow" | "comment";
  on: boolean;
  /** The media or user id the URL names. */
  id: string | null;
}

/**
 * What a write request is, from its v1 URL: likes, saves, follows and comments. GraphQL mutations
 * are told by their `data` keys (`writeOfGraphql`). Unconfirmed on a device; see `.specs/current.md`.
 */
export function writeOfPath(path: string): WriteAnswer | null {
  let match = /^\/(?:web\/)?likes\/(\d+)\/(like|unlike)\/$/.exec(path) ?? /^\/media\/(\d+)(?:_\d+)?\/(like|unlike)\/$/.exec(path);
  if (match) return { action: "like", on: match[2] === "like", id: match[1] };
  match = /^\/(?:web\/)?save\/(\d+)\/(save|unsave)\/$/.exec(path) ?? /^\/media\/(\d+)(?:_\d+)?\/(save|unsave)\/$/.exec(path);
  if (match) return { action: "save", on: match[2] === "save", id: match[1] };
  match = /^\/(?:web\/)?friendships\/(\d+)\/(follow|unfollow)\/$/.exec(path);
  if (match) return { action: "follow", on: match[2] === "follow", id: match[1] };
  match = /^\/friendships\/(create|destroy)\/(\d+)\/$/.exec(path);
  if (match) return { action: "follow", on: match[1] === "create", id: match[2] };
  match = /^\/(?:web\/)?comments\/(\d+)\/add\/$/.exec(path) ?? /^\/media\/(\d+)(?:_\d+)?\/comment\/$/.exec(path);
  if (match) return { action: "comment", on: true, id: match[1] };
  return null;
}

/**
 * The GraphQL mutations the applet's writes can cause, by their exact `data` root field. Names
 * not in this table are never writes: read connections such as a likers or followers list share
 * words with them. Unconfirmed on a device (see `.specs/current.md`): a name Instagram uses that is
 * missing here leaves the write's outcome unknown, never wrong.
 */
export const GRAPHQL_WRITES: Readonly<Record<string, Omit<WriteAnswer, "id">>> = {
  // Seen on a phone (2026-12): the mobile website's like, save and comment.
  xig_media_like: { action: "like", on: true },
  xig_media_unlike: { action: "like", on: false },
  xig_media_save: { action: "save", on: true },
  xig_media_unsave: { action: "save", on: false },
  xig_comment_create: { action: "comment", on: true },
  xdt_mark_media_like: { action: "like", on: true },
  xdt_mark_media_unlike: { action: "like", on: false },
  xdt_unmark_media_like: { action: "like", on: false },
  xdt_api__v1__media__media_id__like: { action: "like", on: true },
  xdt_api__v1__media__media_id__unlike: { action: "like", on: false },
  xdt_api__v1__web__likes__media_id__like: { action: "like", on: true },
  xdt_api__v1__web__likes__media_id__unlike: { action: "like", on: false },
  xdt_api__v1__web__save__media_id__save: { action: "save", on: true },
  xdt_api__v1__web__save__media_id__unsave: { action: "save", on: false },
  xdt_api__v1__media__media_id__save: { action: "save", on: true },
  xdt_api__v1__media__media_id__unsave: { action: "save", on: false },
  xdt_create_friendship: { action: "follow", on: true },
  xdt_destroy_friendship: { action: "follow", on: false },
  xdt_api__v1__friendships__create__target_user_id: { action: "follow", on: true },
  xdt_api__v1__friendships__destroy__target_user_id: { action: "follow", on: false },
  xdt_api__v1__web__comments__media_id__add: { action: "comment", on: true },
  xdt_api__v1__media__media_id__comment: { action: "comment", on: true },
};

export const isWriteRoot = (name: string) => Object.hasOwn(GRAPHQL_WRITES, name);

/** The id a write's answer names: the media's or the user's, in its root object; null when none. */
function writeIdOf(root: unknown): string | null {
  if (!isObject(root)) return null;
  return idAt(root, "media_id", "target_user_id", "user_id")
    ?? idAt(objectAt(root, "media"), "pk", "id")
    ?? idAt(objectAt(root, "user"), "pk", "id")
    ?? idAt(objectAt(root, "comment"), "media_id")
    ?? idAt(root, "pk", "id");
}

/**
 * A GraphQL mutation answer by its exact `data` root field (`GRAPHQL_WRITES`), with the media or
 * user id its answer names. A write answer without an id is still a write (its data is no read),
 * but it confirms no waiting write (`answerOf`).
 */
export function writeOfGraphql(roots: Json): WriteAnswer | null {
  for (const key of Object.keys(roots)) {
    const found = GRAPHQL_WRITES[key];
    // The `xig_` answers' shapes are unconfirmed: an id read from them could be the new comment's,
    // so they name none and confirm only the one write of their kind waiting (`answerOf`).
    if (found && Object.hasOwn(GRAPHQL_WRITES, key)) return { ...found, id: key.startsWith("xig_") ? null : writeIdOf(roots[key]) };
  }
  return null;
}

/** Whether a write's answer says it took: a 200 whose JSON has no failure status. */
/** A direct message the website sends: a story reply is one (UNCONFIRMED names). */
export const isSendPath = (path: string) => /^\/direct_v2\/threads\/broadcast\/[a-z_]{1,40}\/$/.test(path);
export const isSendRoot = (name: string) => /direct.*(send|broadcast)|reel_share|send_message|story_reply/i.test(name);

export function commentLikeRoot(roots: Json) {
  for (const [key, value] of Object.entries(roots)) {
    const match = /^(?:xig_comment_|xdt_comment_|xdt_api__v1__web__comments__comment_id__|xdt_api__v1__media__comment_id__comment_)(like|unlike)$/.exec(key);
    if (!match || !isObject(value)) continue;
    const id = idAt(value, "comment_id", "comment_pk") ?? idAt(objectAt(value, "comment"), "pk", "id", "strong_id__") ?? idAt(value, "pk", "id");
    return { id, on: match[1] === "like", refused: value.status === "fail" || value.success === false };
  }
  return null;
}

/** A comment like or unlike the website sends, with the comment's id. */
export function commentLikeOfPath(path: string): { id: string; on: boolean } | null {
  const match = /^\/(?:web\/)?comments\/(\d+)\/(like|unlike)\/$/.exec(path) ?? /^\/(?:web\/)?comments\/(like|unlike)\/(\d+)\/$/.exec(path) ?? /^\/media\/(\d+)\/comment_(like|unlike)\/$/.exec(path);
  if (!match) return null;
  const [word, id] = match[1] === "like" || match[1] === "unlike" ? [match[1], match[2]!] : [match[2]!, match[1]!];
  return { id, on: word === "like" };
}

export function writeOk(status: number, json: unknown): boolean {
  if (status < 200 || status >= 300) return false;
  if (!isObject(json)) return status === 200;
  if (json.status === "fail" || isObject(json.errors) || (Array.isArray(json.errors) && json.errors.length > 0)) return false;
  return true;
}
