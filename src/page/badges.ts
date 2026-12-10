/**
 * The unread counts for the applet's notifications (`badges`, decision-0015), read only from what
 * Instagram's page already has: the numbers on its own Direct and Notifications badges, and the
 * count answers its page asks for on its own. Nothing here asks Instagram for anything or opens
 * the inbox or the activity page, which would mark them read. Counts only, never content.
 *
 * Probes, none seen on a device yet:
 * - the badges: a number in the `a[href^="/direct/inbox"]` and `a[href^="/notifications"]` links,
 *   or "N new" / "N unread" in their labels;
 * - `direct_v2/get_badge_count` (`badge_count`);
 * - `notifications/badge` (`badge_payload.<user id>` with `activities`, `likes`, `comment_likes`,
 *   `comments`, `relationships`, `usertags`, `photos_of_you`, `mentions`) and the `counts` of
 *   `news/inbox`, in the same fields.
 */
import type { Badges, CountSource, KindCounts } from "../shared/feeds.ts";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const count = (value: unknown): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);

export const NO_BADGES: Badges = Object.freeze({ activity: null, activityFrom: null, kinds: null, dm: null, dmFrom: null });

/** Links the page draws more than this many of are not its navigation badges. */
const LINKS_MAX = 6;

/** The count a badge link shows: a number in its label or in a leaf of its own, 0 with none, null without the link. */
export function badgeCount(links: Iterable<Element>): number | null {
  let found: number | null = null;
  let seen = 0;
  for (const link of links) {
    if (++seen > LINKS_MAX) break;
    const labels = [link, ...link.querySelectorAll("[aria-label]")].map(element => element.getAttribute("aria-label") ?? "").join(" ");
    const labelled = /(\d{1,4})\+?\s+(?:new|unread)\b/i.exec(labels);
    let value = labelled ? Number(labelled[1]) : 0;
    if (!labelled) {
      for (const leaf of link.querySelectorAll("span, div")) {
        if (leaf.childElementCount) continue;
        const digits = /^(\d{1,3})\+?$/.exec((leaf.textContent ?? "").trim());
        if (digits) { value = Number(digits[1]); break; }
      }
    }
    found = Math.max(found ?? 0, value);
  }
  return found;
}

/** The counts the page's own badges show. */
export function navBadges(doc: Document): { activity: number | null; dm: number | null } {
  return {
    activity: badgeCount(doc.querySelectorAll('a[href^="/notifications"]')),
    dm: badgeCount(doc.querySelectorAll('a[href^="/direct/inbox"]')),
  };
}

/** The activity counts of one object, by kind, and their total; null when it names none. */
export function kindsIn(value: unknown): { total: number; kinds: KindCounts | null } | null {
  if (!isObject(value)) return null;
  const sum = (...keys: string[]) => {
    let any = false;
    let total = 0;
    for (const key of keys) {
      const n = count(value[key]);
      if (n !== null) { any = true; total += n; }
    }
    return any ? total : null;
  };
  const likes = sum("likes", "comment_likes");
  const comments = sum("comments");
  const follows = sum("relationships", "new_followers");
  const mentions = sum("usertags", "photos_of_you", "mentions");
  const named = [likes, comments, follows, mentions].some(n => n !== null);
  const activities = count(value.activities);
  if (!named && activities === null) return null;
  const kinds = named ? { likes: likes ?? 0, comments: comments ?? 0, follows: follows ?? 0, mentions: mentions ?? 0 } : null;
  return { total: activities ?? (kinds ? kinds.likes + kinds.comments + kinds.follows + kinds.mentions : 0), kinds };
}

/** The first value of `key` in `root`, breadth first, at most four levels down. */
export function findCount(root: unknown, key: string): number | null {
  let level: unknown[] = [root];
  for (let depth = 0; depth <= 4 && level.length; depth++) {
    const next: unknown[] = [];
    for (const node of level) {
      if (!isObject(node)) continue;
      const value = count(node[key]);
      if (value !== null) return value;
      for (const child of Object.values(node)) if (child && typeof child === "object") next.push(...(Array.isArray(child) ? child : [child]));
    }
    level = next;
  }
  return null;
}

/** What a count answer says, by its v1 path; null for any other answer. `meId` picks the account's entry. */
export function countsOfAnswer(path: string, json: unknown, meId: string | null): Partial<Badges> | null {
  if (path === "/direct_v2/get_badge_count/") {
    const dm = findCount(json, "badge_count");
    return dm === null ? null : { dm, dmFrom: "api" };
  }
  let source: unknown = null;
  if (path === "/notifications/badge/") {
    const payload = isObject(json) ? json.badge_payload : null;
    if (isObject(payload)) source = (meId && payload[meId]) ?? Object.values(payload).find(isObject) ?? null;
  } else if (path === "/news/inbox/") {
    source = isObject(json) ? json.counts : null;
  } else return null;
  const found = kindsIn(source);
  return found ? { activity: found.total, kinds: found.kinds, activityFrom: "api" } : null;
}

/**
 * Joins what a source says into the value: an answer's count is kept over the badge's from then
 * on, so the two never take turns. Returns the same object when nothing changed.
 */
export function joinBadges(state: Badges, next: Partial<Badges>, from: CountSource): Badges {
  let out = state;
  const put = (patch: Partial<Badges>) => { out = { ...out, ...patch }; };
  if (next.activity !== undefined && next.activity !== null && !(from === "dom" && state.activityFrom === "api")) {
    if (next.activity !== state.activity || state.activityFrom !== from || JSON.stringify(next.kinds ?? null) !== JSON.stringify(state.kinds)) {
      put({ activity: next.activity, activityFrom: from, kinds: from === "api" ? next.kinds ?? null : null });
    }
  }
  if (next.dm !== undefined && next.dm !== null && !(from === "dom" && state.dmFrom === "api")) {
    if (next.dm !== state.dm || state.dmFrom !== from) put({ dm: next.dm, dmFrom: from });
  }
  return out;
}
