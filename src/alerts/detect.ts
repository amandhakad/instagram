/**
 * Which notifications to post, decided from what Instagram's page already has (decision-0015): the
 * unread counts on its badges or in its count answers, the activity rows its Notifications page
 * loaded, and the inbox rows its Direct page shows. Pure: no SDK, no timers, no storage; the clock
 * is passed in, and `watch.ts` feeds it, posts what it returns and stores its marks.
 *
 * Rules:
 * - The first copy of each source in a run (or for an account) only sets the baseline: nothing
 *   already there at a cold start, or when notifications were turned on, is notified.
 * - A row is new only past the high-water mark (an activity's time) or, without a time, above the
 *   first row already seen, and when its id is not among the ids seen. The marks hold ids, hashes
 *   and times only, never content.
 * - An inbox row is named by its title and preview, which change for many reasons besides a new
 *   message (a reaction, a "Seen" line, a message read elsewhere). A changed row notifies on its
 *   own only when Instagram marks it unread; a row Instagram marks read never does; a row whose
 *   mark is not known only names the message a rise of the Direct count announces.
 * - The account's own actions and messages never notify.
 * - While the person looks at the screen a source belongs to, it notifies nothing and what was
 *   waiting for it is dropped.
 * - Per channel (activity, messages), one notification at most every `GAP_MS` and `HOUR_MAX` an
 *   hour; what arrives in between collapses into one summary that replaces the last.
 * - An account change starts again from empty marks and a new baseline.
 */
import { ORIGIN, type ActivityRow, type ThreadRow } from "../model.ts";
import { hash, type Badges } from "../shared/feeds.ts";

export type Channel = "activity" | "dm";
/** The kinds the person can turn on and off in Settings. */
export type Kind = "messages" | "likes" | "comments" | "follows" | "mentions";
export type Prefs = { on: boolean } & Record<Kind, boolean>;

/** What is stored between runs: ids, hashes and times only. */
export interface Marks {
  /** The account they belong to, lower case. */
  account: string | null;
  /** The newest activity time seen, epoch milliseconds. */
  notice: number;
  /** Ids already seen, newest last, at most `IDS_MAX`. */
  ids: string[];
}

/** Whether the person is looking at the screen each channel belongs to. */
export interface Looking { activity: boolean; messages: boolean }

/** A notification for `genesis.notifications.post`. */
export interface Alert { id: string; title: string; body?: string; url: string }

export const GAP_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const HOUR_MAX = 12;
export const IDS_MAX = 200;
export const BODY_MAX = 500;

export const EMPTY_MARKS: Marks = Object.freeze({ account: null, notice: 0, ids: [] as string[] }) as Marks;
const ACTIVITY_URL = `${ORIGIN}/notifications/`;
const INBOX_URL = `${ORIGIN}/direct/inbox/`;

/** A stored marks document, checked field by field; anything else is empty marks. */
export function marksOf(stored: unknown): Marks {
  const value = stored && typeof stored === "object" ? stored as Record<string, unknown> : {};
  return {
    account: typeof value.account === "string" && value.account.length <= 64 ? value.account : null,
    notice: typeof value.notice === "number" && Number.isFinite(value.notice) && value.notice >= 0 ? value.notice : 0,
    ids: Array.isArray(value.ids) ? value.ids.filter((id): id is string => typeof id === "string" && id.length <= 80).slice(-IDS_MAX) : [],
  };
}

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** A notification id Genesis accepts: 1 to 64 letters, digits, `.`, `_` or `-`. */
export const alertId = (prefix: string, id: string) => `${prefix}-${id.replace(/[^A-Za-z0-9._-]/g, "_")}`.slice(0, 64);

/** An https URL on instagram.com, the applet's origin, or null. */
export function igUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, ORIGIN);
    return url.origin === ORIGIN ? url.href : null;
  } catch {
    return null;
  }
}

/** The kind of an activity row, by Instagram's wording; null for other activity (suggestions, reminders). */
export function kindOf(text: string): Exclude<Kind, "messages"> | null {
  if (/\b(started following you|requested to follow you|follow request)/i.test(text)) return "follows";
  if (/\b(mentioned you|tagged you)/i.test(text)) return "mentions";
  if (/\b(commented|replied to your)/i.test(text)) return "comments";
  if (/\bliked\b/i.test(text)) return "likes";
  return null;
}

const TITLES: Record<Kind, string> = {
  likes: "New like", comments: "New comment", follows: "New follower", mentions: "New mention", messages: "New message",
};

/**
 * One row as a candidate: its id, its time, its kind and the notification it would be on its own.
 * `sure` is false for a row that may have changed without news: it only names a count's rise.
 * `quiet` rows never notify.
 */
interface Found { id: string; at: number; kind: Kind | null; own: boolean; alert: Alert; sure: boolean; quiet?: boolean }

/** An activity row of the `activity` feed; `viewer` is the account's username in lower case. */
export function foundActivity(row: ActivityRow, viewer: string): Found {
  const text = oneLine(row.parts.map(part => part.text).join(""));
  const kind = kindOf(text);
  return {
    id: `a:${row.id}`,
    at: typeof row.at === "number" && row.at > 0 ? row.at : 0,
    kind,
    own: row.user !== null && row.user.toLowerCase() === viewer,
    alert: { id: alertId("ig-a", row.id), title: kind ? TITLES[kind] : "New activity", body: cut(text, BODY_MAX) || undefined, url: igUrl(row.url) ?? ACTIVITY_URL },
    sure: true,
  };
}

/** Instagram's preview of the account's own last message in a chat. */
const OWN_PREVIEW = /^You(:| sent| replied| reacted| liked| shared| unsent)/i;

/** An inbox row: the chat's newest line, named by a hash of its title and preview. */
export function foundThread(row: ThreadRow): Found {
  const preview = oneLine(row.preview ?? "");
  return {
    id: `t:${hash(`${row.title}\u0000${preview}`)}`,
    at: 0,
    kind: "messages",
    own: OWN_PREVIEW.test(preview),
    alert: { id: alertId("ig-t", hash(`${row.title}\u0000${preview}`)), title: TITLES.messages, body: cut(preview ? `${row.title}: ${preview}` : row.title, BODY_MAX), url: INBOX_URL },
    sure: row.unread === true,
    quiet: row.unread === false,
  };
}

const summary = (channel: Channel, n: number): Alert => channel === "dm"
  ? { id: "ig-messages", title: n === 1 ? "1 new message" : `${n} new messages`, url: INBOX_URL }
  : { id: "ig-activity", title: n === 1 ? "1 new notification" : `${n} new notifications`, url: ACTIVITY_URL };

/**
 * What waits for a channel: rows on their own, the counts' rises by source, and `hints`, changed
 * rows that are not news on their own but name the one message a count's rise announces.
 */
interface Pending { singles: Alert[]; hints: Alert[]; seen: Set<string>; rises: Map<string, number> }
const emptyPending = (): Pending => ({ singles: [], hints: [], seen: new Set(), rises: new Map() });
const sizeOf = (queue: Pending) => Math.max(queue.singles.length, ...queue.rises.values());

const ACTIVITY_KINDS = ["likes", "comments", "follows", "mentions"] as const;

export interface Detector {
  /** The account Instagram shows, lower case; another account than the marks' starts again from empty. */
  account(user: string): void;
  /** The counts one context's page has, `source` naming the context. */
  counts(source: string, badges: Badges, looking: Looking): void;
  /** A fresh copy of the activity rows, newest first. */
  activity(rows: readonly ActivityRow[], looking: Looking): void;
  /** A fresh copy of the inbox rows, newest first. */
  threads(rows: readonly ThreadRow[], looking: Looking): void;
  /** Drops what waits for a screen the person now looks at. */
  look(looking: Looking): void;
  /** The notifications due at `now`; each is then counted as sent. */
  take(now: number): Alert[];
  /** When `take` next has something to give, or null. */
  nextAt(): number | null;
  /** The marks to store, and whether they changed since the last call. */
  marks(): { marks: Marks; changed: boolean };
  prefs(prefs: Prefs): void;
}

export function createDetector(options: { marks: Marks; prefs: Prefs }): Detector {
  let marks: Marks = { ...options.marks, ids: [...options.marks.ids] };
  let prefs = options.prefs;
  let changed = false;
  let seenIds = new Set(marks.ids);
  /** Each list's first copy in this run (or for this account) only sets the baseline. */
  let based = { activity: false, threads: false };
  /** The last count of each source; a source's first count is its baseline. */
  let last = new Map<string, number>();
  const pending: Record<Channel, Pending> = { activity: emptyPending(), dm: emptyPending() };
  const sent: Record<Channel, number[]> = { activity: [], dm: [] };

  const wants = (kind: Kind | null) => kind !== null && prefs.on && prefs[kind];
  const anyActivity = () => ACTIVITY_KINDS.some(kind => wants(kind));

  function remember(id: string) {
    if (seenIds.has(id)) return;
    seenIds.add(id);
    marks.ids.push(id);
    if (marks.ids.length > IDS_MAX) {
      for (const old of marks.ids.splice(0, marks.ids.length - IDS_MAX)) seenIds.delete(old);
    }
    changed = true;
  }

  function look(looking: Looking) {
    if (looking.activity) pending.activity = emptyPending();
    if (looking.messages) pending.dm = emptyPending();
  }

  /** A count of one source: a rise past the last one waits, unless the person looks or the kind is off. */
  function count(key: string, value: number | null, channel: Channel, looking: boolean) {
    if (value === null) return;
    const before = last.get(key);
    last.set(key, value);
    if (before === undefined || value <= before || looking) return;
    const rises = pending[channel].rises;
    rises.set(key, (rises.get(key) ?? 0) + value - before);
  }

  /**
   * Files the rows of one list, newest first. Without a time, a row is new only above the first
   * row already seen, so a list that loads further down, or comes back rearranged, is not news.
   */
  function found(channel: Channel, rows: Found[], baseline: boolean, looking: boolean) {
    const firstSeen = rows.findIndex(row => seenIds.has(row.id));
    const mark = marks.notice;
    rows.forEach((row, index) => {
      const fresh = !seenIds.has(row.id) && (row.at > 0 ? row.at > mark : firstSeen > index);
      remember(row.id);
      if (row.at > marks.notice) { marks.notice = row.at; changed = true; }
      if (baseline || !fresh || looking || row.own || row.quiet || !wants(row.kind)) return;
      const queue = pending[channel];
      if (queue.seen.has(row.id)) return;
      queue.seen.add(row.id);
      (row.sure ? queue.singles : queue.hints).push(row.alert);
    });
  }

  const reset = (account: string) => {
    marks = { account, notice: 0, ids: [] };
    seenIds = new Set();
    based = { activity: false, threads: false };
    last = new Map();
    pending.activity = emptyPending();
    pending.dm = emptyPending();
    changed = true;
  };

  return {
    account(user) {
      const account = user.toLowerCase();
      if (marks.account === account) return;
      // Stored marks of no account yet (a first run) are kept for it; another account starts again.
      if (marks.account === null) { marks.account = account; changed = true; return; }
      reset(account);
    },
    counts(source, badges, looking) {
      look(looking);
      if (badges.activityFrom) {
        // By kind when the answer says, so only the kinds turned on count; otherwise the total.
        const value = badges.kinds ? ACTIVITY_KINDS.reduce((sum, kind) => sum + (wants(kind) ? badges.kinds![kind] : 0), 0)
          : anyActivity() ? badges.activity : null;
        count(`${source}:activity:${badges.activityFrom}:${badges.kinds ? "kinds" : "total"}`, value, "activity", looking.activity || !anyActivity());
      }
      if (badges.dmFrom) count(`${source}:dm:${badges.dmFrom}`, badges.dm, "dm", looking.messages || !wants("messages"));
    },
    activity(rows, looking) {
      look(looking);
      const baseline = !based.activity;
      based.activity = true;
      const viewer = marks.account ?? "";
      found("activity", rows.map(row => foundActivity(row, viewer)), baseline, looking.activity);
    },
    threads(rows, looking) {
      look(looking);
      const baseline = !based.threads;
      based.threads = true;
      found("dm", rows.filter(row => row.preview).map(foundThread), baseline, looking.messages);
    },
    look,
    take(now) {
      const out: Alert[] = [];
      for (const channel of ["activity", "dm"] as const) {
        const queue = pending[channel];
        const n = sizeOf(queue);
        if (n <= 0) continue;
        sent[channel] = sent[channel].filter(time => now - time < HOUR_MS);
        const times = sent[channel];
        if (times.length && now - times[times.length - 1]! < GAP_MS) continue;
        if (times.length >= HOUR_MAX) continue;
        const single = n === 1 ? (queue.singles.length === 1 ? queue.singles[0] : queue.singles.length === 0 && queue.hints.length === 1 ? queue.hints[0] : undefined) : undefined;
        out.push(single ?? summary(channel, n));
        times.push(now);
        pending[channel] = emptyPending();
      }
      return out;
    },
    nextAt() {
      let next: number | null = null;
      for (const channel of ["activity", "dm"] as const) {
        if (sizeOf(pending[channel]) <= 0) continue;
        const times = sent[channel];
        let at = times.length ? times[times.length - 1]! + GAP_MS : 0;
        if (times.length >= HOUR_MAX) at = Math.max(at, times[times.length - HOUR_MAX]! + HOUR_MS);
        next = next === null ? at : Math.min(next, at);
      }
      return next;
    },
    marks() {
      const result = { marks: { ...marks, ids: [...marks.ids] }, changed };
      changed = false;
      return result;
    },
    prefs(next) {
      prefs = next;
      // The counts depend on the kinds turned on: each source sets its baseline again.
      last = new Map();
      if (!wants("messages")) pending.dm = emptyPending();
      if (!anyActivity()) pending.activity = emptyPending();
      for (const channel of ["activity", "dm"] as const) pending[channel].rises.clear();
    },
  };
}
